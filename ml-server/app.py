from flask import Flask, request, jsonify
from flask_cors import CORS
import os
import joblib
import numpy as np
import pandas as pd

app = Flask(__name__)
CORS(app)

MODEL_DIR = os.path.join(os.path.dirname(__file__), 'models')

# ---------------------------------------------------------------------------
# Load Crop Yield Forecaster (TargetEncoder + HistGradientBoostingRegressor)
# ---------------------------------------------------------------------------
try:
    crop_model = joblib.load(os.path.join(MODEL_DIR, 'crop_model_v1.joblib'))
    crop_model_meta = joblib.load(os.path.join(MODEL_DIR, 'crop_model_meta.joblib'))
    print("Crop Yield Forecaster pipeline loaded successfully.")
except Exception as e:
    print("Warning: Crop yield pipeline not found. Run train_crop_model.py first.", e)
    crop_model, crop_model_meta = None, None


# ---------------------------------------------------------------------------
# Load Crop Recommender (Random Forest Classifier - Stage 1)
# ---------------------------------------------------------------------------
try:
    crop_recommender = joblib.load(os.path.join(MODEL_DIR, 'crop_recommender_v1.joblib'))
    crop_recommender_meta = joblib.load(os.path.join(MODEL_DIR, 'crop_recommender_meta.joblib'))
    print("Crop Recommender model loaded successfully.")
except Exception as e:
    print("Warning: Crop recommender model not found. Run train_crop_recommender.py first.", e)
    crop_recommender, crop_recommender_meta = None, None

# ---------------------------------------------------------------------------
# Canonical Crop Mapping: Stage 1 (Recommender) -> Stage 2 (Forecaster)
# ---------------------------------------------------------------------------
CROP_CANONICAL_MAPPING = {
    'Cotton': 'Cotton(Lint)',
    'Chickpea': 'Gram',
    'Mungbean': 'Moong(Green Gram)',
    'Pigeonpeas': 'Arhar/Tur',
    'Kidneybeans': 'Beans & Mutter(Vegetable)',
    'Mothbeans': 'Moth',
    'Lentil': 'Masoor',
    'Paddy': 'Rice',
}


def _extract_metric(norm_dict, name, *aliases):
    all_keys = [name.lower()] + [a.lower() for a in aliases]
    for k in all_keys:
        if k in norm_dict and norm_dict[k] is not None and str(norm_dict[k]).strip() != '':
            try:
                return float(norm_dict[k])
            except (ValueError, TypeError):
                raise ValueError(f"Parameter '{name}' must be a valid numeric value.")
    raise ValueError(f"Missing required parameter '{name}'.")


def _resolve_forecaster_crop(crop_name):
    return CROP_CANONICAL_MAPPING.get(crop_name, crop_name)


def _get_forecast_support(state, district, season, forecaster_crop):
    if not crop_model_meta:
        return {
            'support_level': 'unknown',
            'district_season_rows': 0,
            'state_season_rows': 0,
            'state_rows': 0,
            'historical_mean_yield': None,
        }

    ds_map = crop_model_meta.get('district_season_crop_counts', {})
    ss_map = crop_model_meta.get('state_season_crop_stats', {})
    sc_map = crop_model_meta.get('state_crop_rows', {})

    ds_entry = ds_map.get(f"{state}|{district}|{season}|{forecaster_crop}")
    ss_entry = ss_map.get(f"{state}|{season}", {}).get(forecaster_crop)
    state_rows = int(sc_map.get(f"{state}|{forecaster_crop}", 0))

    ds_rows = int(ds_entry['rows']) if ds_entry else 0
    ss_rows = int(ss_entry['rows']) if ss_entry else 0
    hist_mean = ds_entry['mean_yield'] if ds_entry else (ss_entry['mean_yield'] if ss_entry else None)

    if ds_rows > 0:
        level = 'district_season'
    elif ss_rows > 0:
        level = 'state_season'
    elif state_rows > 0:
        level = 'state_only'
    else:
        level = 'extrapolated'

    return {
        'support_level': level,
        'district_season_rows': ds_rows,
        'state_season_rows': ss_rows,
        'state_rows': state_rows,
        'historical_mean_yield': hist_mean,
    }


def _get_regional_top_historical(state, season, exclude_crops=None, limit=3):
    if not crop_model_meta:
        return []
    ss_entries = crop_model_meta.get('state_season_crop_stats', {}).get(f"{state}|{season}", {})
    if not ss_entries:
        return []
    excluded = set(exclude_crops or [])
    ranked = sorted(ss_entries.items(), key=lambda kv: kv[1]['total_area'], reverse=True)
    results = []
    for crop_name, stats in ranked:
        if crop_name in excluded:
            continue
        results.append({
            'crop': crop_name,
            'rows': int(stats['rows']),
            'total_area': stats['total_area'],
            'mean_yield': stats['mean_yield'],
        })
        if len(results) >= limit:
            break
    return results


def _collect_telemetry_warnings(n, p, k, temp, humidity, ph, rainfall, min_z_dist):
    warnings = []
    bounds = (crop_recommender_meta or {}).get('feature_bounds', {})
    out_of_bounds = []
    checks = [
        ('N', n, 'kg/ha'),
        ('P', p, 'kg/ha'),
        ('K', k, 'kg/ha'),
        ('temperature', temp, '°C'),
        ('humidity', humidity, '%'),
        ('ph', ph, 'pH'),
        ('rainfall', rainfall, 'mm'),
    ]
    for key, val, unit in checks:
        b = bounds.get(key)
        if not b:
            continue
        if val > b['max'] + (10.0 if key in ('N', 'P', 'K', 'rainfall') else 2.0):
            out_of_bounds.append(f"{key}={val:g} (trained ≤ {b['max']:.0f} {unit})")
        elif val < b['min'] - (5.0 if key in ('N', 'P', 'K', 'rainfall') else 1.0):
            out_of_bounds.append(f"{key}={val:g} (trained ≥ {b['min']:.0f} {unit})")

    if out_of_bounds:
        warnings.append(
            "Input(s) exceed Stage-1 training bounds: "
            + ", ".join(out_of_bounds)
            + ". Soil Health Card high-range kg/ha values may reduce classifier confidence."
        )
    if min_z_dist is not None and min_z_dist > 3.5:
        warnings.append(
            "Soil and climate combination lies outside typical Stage-1 crop clusters (out-of-distribution telemetry); suitability scores are approximate."
        )
    return warnings


def _rank_stage1_crops(features_df, state=None, season=None, k=3, min_alt_confidence=0.01):
    rf_proba = crop_recommender.predict_proba(features_df)[0]
    classes = [str(c) for c in crop_recommender.classes_]

    # Compute standardized Gaussian agronomic affinity if profile stats are available
    class_means = (crop_recommender_meta or {}).get('class_means', {})
    class_stds = (crop_recommender_meta or {}).get('class_stds', {})
    x_vec = features_df.iloc[0].to_numpy(dtype=float)

    z_distances = {}
    raw_scores = {}
    if class_means and class_stds:
        gauss_raw = {}
        for idx, cls_name in enumerate(classes):
            mu = np.asarray(class_means[cls_name], dtype=float)
            sd = np.asarray(class_stds[cls_name], dtype=float)
            z_rms = float(np.sqrt(np.mean(((x_vec - mu) / sd) ** 2)))
            z_distances[cls_name] = z_rms
            gauss_raw[cls_name] = float(np.exp(-0.5 * (z_rms ** 2) / 9.0))
        g_sum = sum(gauss_raw.values()) or 1.0
        for idx, cls_name in enumerate(classes):
            raw_scores[cls_name] = 0.75 * float(rf_proba[idx]) + 0.25 * (gauss_raw[cls_name] / g_sum)
    else:
        for idx, cls_name in enumerate(classes):
            raw_scores[cls_name] = float(rf_proba[idx])

    known_crops = set((crop_model_meta or {}).get('known_crops', []))
    excluded_unsupported = []
    if known_crops:
        supported_classes = []
        for c in classes:
            fc = _resolve_forecaster_crop(c)
            if fc in known_crops:
                supported_classes.append(c)
            elif raw_scores[c] >= 0.05:
                excluded_unsupported.append(c)
    else:
        supported_classes = list(classes)

    regional_filter_mode = 'global'
    active_classes = supported_classes
    if state and season and crop_model_meta:
        ss_stats = crop_model_meta.get('state_season_crop_stats', {}).get(f"{state}|{season}", {})
        ss_matches = [c for c in supported_classes if _resolve_forecaster_crop(c) in ss_stats]
        if ss_matches:
            active_classes = ss_matches
            regional_filter_mode = 'state_season'
        else:
            sc_map = crop_model_meta.get('state_crop_rows', {})
            s_matches = [c for c in supported_classes if sc_map.get(f"{state}|{_resolve_forecaster_crop(c)}", 0) > 0]
            if s_matches:
                active_classes = s_matches
                regional_filter_mode = 'state_fallback'
            else:
                regional_filter_mode = 'global_fallback'

    total_active = sum(raw_scores[c] for c in active_classes)
    if total_active <= 0:
        norm_scores = {c: 1.0 / max(len(active_classes), 1) for c in active_classes}
    else:
        norm_scores = {c: raw_scores[c] / total_active for c in active_classes}

    ranked = sorted(active_classes, key=lambda c: norm_scores[c], reverse=True)
    selected = []
    for idx, cls_name in enumerate(ranked[:k]):
        conf = round(float(norm_scores[cls_name]), 4)
        if idx > 0 and conf < min_alt_confidence:
            continue
        selected.append({
            'crop': cls_name,
            'forecaster_crop': _resolve_forecaster_crop(cls_name),
            'confidence': conf,
        })

    min_z = min((z_distances[c] for c in active_classes if c in z_distances), default=None)
    return selected, {
        'regional_filter_mode': regional_filter_mode,
        'excluded_unsupported': excluded_unsupported,
        'min_z_distance': min_z,
    }


# ---------------------------------------------------------------------------
# /predict/recommend — Random Forest Classifier (Stage 1 Isolated Endpoint)
# ---------------------------------------------------------------------------
@app.route('/predict/recommend', methods=['POST'])
def predict_recommend():
    if crop_recommender is None:
        return jsonify({'error': 'Crop recommender model not initialized on server'}), 500

    try:
        raw_data = request.get_json() or {}
        norm_data = {str(k).lower(): v for k, v in raw_data.items()}

        n = _extract_metric(norm_data, 'N', 'nitrogen')
        p = _extract_metric(norm_data, 'P', 'phosphorus')
        k = _extract_metric(norm_data, 'K', 'potassium')
        temp = _extract_metric(norm_data, 'temperature', 'temp')
        humidity = _extract_metric(norm_data, 'humidity')
        ph = _extract_metric(norm_data, 'ph')
        rainfall = _extract_metric(norm_data, 'rainfall', 'rain')

        if n < 0 or p < 0 or k < 0:
            return jsonify({'error': 'Nutrient metrics (N, P, K) must be non-negative.'}), 400
        if not (0.0 <= ph <= 14.0):
            return jsonify({'error': 'Soil pH must be between 0.0 and 14.0.'}), 400
        if humidity < 0 or humidity > 100:
            return jsonify({'error': 'Relative humidity must be between 0% and 100%.'}), 400
        if rainfall < 0:
            return jsonify({'error': 'Rainfall must be a non-negative number.'}), 400

        input_df = pd.DataFrame(
            [[n, p, k, temp, humidity, ph, rainfall]],
            columns=['N', 'P', 'K', 'temperature', 'humidity', 'ph', 'rainfall']
        )

        state_opt = norm_data.get('selected_state') or norm_data.get('state')
        season_opt = norm_data.get('selected_season') or norm_data.get('season')
        state_val = str(state_opt).strip().title() if state_opt else None
        season_val = str(season_opt).strip().title() if season_opt else None

        top_recs, rank_meta = _rank_stage1_crops(input_df, state=state_val, season=season_val, k=3)
        best = top_recs[0]
        warnings = _collect_telemetry_warnings(n, p, k, temp, humidity, ph, rainfall, rank_meta['min_z_distance'])

        return jsonify({
            'recommended_crop': best['crop'],
            'confidence': best['confidence'],
            'top_recommendations': top_recs,
            'regional_filter_mode': rank_meta['regional_filter_mode'],
            'telemetry_warnings': warnings,
            'input_metrics': {
                'N': n,
                'P': p,
                'K': k,
                'temperature': temp,
                'humidity': humidity,
                'ph': ph,
                'rainfall': rainfall,
            },
        })

    except ValueError as ve:
        return jsonify({'error': str(ve)}), 400
    except Exception as e:
        print("Crop Recommendation Error:", str(e))
        return jsonify({'error': f"Failed to compute crop recommendation: {str(e)}"}), 500


# ---------------------------------------------------------------------------
# /predict/crop — Chained Two-Stage Pipeline (Stage 1 -> Canonical Map -> Stage 2)
# ---------------------------------------------------------------------------
@app.route('/predict/crop', methods=['POST'])
def predict_crop():
    if crop_model is None or crop_model_meta is None:
        return jsonify({'error': 'Crop yield forecaster model not initialized on server'}), 500

    try:
        raw_data = request.get_json() or {}
        norm_data = {str(k).lower(): v for k, v in raw_data.items()}

        def get_text(*keys):
            for k in keys:
                lk = k.lower()
                if lk in norm_data and norm_data[lk] is not None and str(norm_data[lk]).strip() != '':
                    return str(norm_data[lk]).strip()
            return ''

        # 1. Parse and validate logistics
        raw_state = get_text('selected_state', 'state').title()
        raw_district = get_text('selected_district', 'district').title()
        raw_season = get_text('selected_season', 'season').title()

        year_str = get_text('crop_year', 'year')
        try:
            year = int(year_str) if year_str else crop_model_meta['year_max']
        except ValueError:
            return jsonify({'error': 'Crop year must be a valid integer.'}), 400

        area_str = get_text('area')
        try:
            area = float(area_str) if area_str else 0.0
        except ValueError:
            return jsonify({'error': 'Area must be a valid positive number.'}), 400

        if area <= 0:
            return jsonify({'error': 'Area must be a positive number greater than 0.'}), 400

        # 2. Check explicit manual crop override first so Stage 1 never shadows selected_crop
        manual_crop = get_text('selected_crop', 'crop').title()
        has_soil_metrics = (
            any(k in norm_data for k in ['n', 'nitrogen'])
            and any(k in norm_data for k in ['rainfall', 'rain'])
        )

        recommended_crop = None
        confidence = None
        top_recommendations = None
        rank_meta = {'regional_filter_mode': 'manual_override', 'excluded_unsupported': [], 'min_z_distance': None}
        telemetry_warnings = []
        is_manual_override = bool(manual_crop)

        if is_manual_override:
            raw_crop = manual_crop
            recommended_crop = manual_crop
        elif has_soil_metrics:
            if crop_recommender is None:
                return jsonify({'error': 'Crop recommender model not initialized on server'}), 500

            n = _extract_metric(norm_data, 'N', 'nitrogen')
            p = _extract_metric(norm_data, 'P', 'phosphorus')
            k = _extract_metric(norm_data, 'K', 'potassium')
            temp = _extract_metric(norm_data, 'temperature', 'temp')
            humidity = _extract_metric(norm_data, 'humidity')
            ph = _extract_metric(norm_data, 'ph')
            rainfall = _extract_metric(norm_data, 'rainfall', 'rain')

            if n < 0 or p < 0 or k < 0:
                return jsonify({'error': 'Nutrient metrics (N, P, K) must be non-negative.'}), 400
            if not (0.0 <= ph <= 14.0):
                return jsonify({'error': 'Soil pH must be between 0.0 and 14.0.'}), 400
            if humidity < 0 or humidity > 100:
                return jsonify({'error': 'Relative humidity must be between 0% and 100%.'}), 400
            if rainfall < 0:
                return jsonify({'error': 'Rainfall must be a non-negative number.'}), 400

            rec_df = pd.DataFrame(
                [[n, p, k, temp, humidity, ph, rainfall]],
                columns=['N', 'P', 'K', 'temperature', 'humidity', 'ph', 'rainfall']
            )
            top_recommendations, rank_meta = _rank_stage1_crops(
                rec_df, state=raw_state, season=raw_season, k=3
            )
            recommended_crop = top_recommendations[0]['crop']
            confidence = top_recommendations[0]['confidence']
            raw_crop = recommended_crop
            telemetry_warnings = _collect_telemetry_warnings(
                n, p, k, temp, humidity, ph, rainfall, rank_meta['min_z_distance']
            )
            if rank_meta['regional_filter_mode'] == 'state_fallback':
                telemetry_warnings.append(
                    f"No Stage-1 crops have historical {raw_season} records in {raw_state}; showing {raw_state} multi-season matches instead."
                )
            elif rank_meta['regional_filter_mode'] == 'global_fallback':
                telemetry_warnings.append(
                    f"No Stage-1 crops match historical records in {raw_state}; showing general Stage-1 suitability instead."
                )
        else:
            return jsonify({'error': 'Either soil/climate metrics or selected_crop must be provided.'}), 400

        # 3. Canonical Crop Name Resolution for Stage 2
        forecaster_crop = _resolve_forecaster_crop(raw_crop)

        # 4. Strict vocabulary validation against Stage 2 metadata
        missing = []
        if raw_state not in crop_model_meta['known_states']:
            missing.append(f"State '{raw_state}'")
        if raw_district not in crop_model_meta['known_districts']:
            missing.append(f"District '{raw_district}'")
        if forecaster_crop not in crop_model_meta['known_crops']:
            missing.append(f"Crop '{forecaster_crop}'")
        if raw_season not in crop_model_meta['known_seasons']:
            missing.append(f"Season '{raw_season}'")

        if missing:
            return jsonify({
                'error': f"Unsupported options: {', '.join(missing)}. Please select valid options from the provided lists."
            }), 400

        # Clamp year to trained domain so tree splits don't extrapolate past 2015
        year_min = crop_model_meta['year_min']
        year_max = crop_model_meta['year_max']
        model_year = max(year_min, min(year_max, year))

        # 5. Execute Stage 2: Batched Yield Forecast for Primary + Feasible Alternatives
        crops_to_forecast = (
            [rec['forecaster_crop'] for rec in top_recommendations]
            if top_recommendations
            else [forecaster_crop]
        )
        batch_df = pd.DataFrame(
            [[raw_state, raw_district, fc, model_year, raw_season] for fc in crops_to_forecast],
            columns=['State', 'District', 'Crop', 'Year', 'Season']
        )
        batch_yields = [max(0.0, float(val)) for val in crop_model.predict(batch_df)]

        predicted_yield = batch_yields[0]
        predicted_production = predicted_yield * area
        forecast_support = _get_forecast_support(raw_state, raw_district, raw_season, forecaster_crop)

        if top_recommendations:
            for rec, y_val in zip(top_recommendations, batch_yields):
                rec['yield_tonnes_per_hectare'] = round(y_val, 2)
                rec['production_tonnes'] = round(y_val * area, 2)
                rec['support'] = _get_forecast_support(raw_state, raw_district, raw_season, rec['forecaster_crop'])

        regional_top_historical = _get_regional_top_historical(
            raw_state, raw_season, exclude_crops=[forecaster_crop], limit=3
        )

        response_data = {
            'recommended_crop': recommended_crop,
            'forecaster_crop': forecaster_crop,
            'mode': 'manual_override' if is_manual_override else 'two_stage',
            'yield_tonnes_per_hectare': round(predicted_yield, 2),
            'production_tonnes': round(predicted_production, 2),
            'yield_unit': 'tonnes/ha',
            'answer': round(predicted_yield, 2),
            'production': round(predicted_production, 2),
            'model_year_used': model_year,
            'year_clamped': model_year != year,
            'forecast_support': forecast_support,
            'regional_filter_mode': rank_meta['regional_filter_mode'],
            'regional_top_historical': regional_top_historical,
            'telemetry_warnings': telemetry_warnings,
        }

        if confidence is not None:
            response_data['confidence'] = confidence
        if top_recommendations is not None:
            response_data['top_recommendations'] = top_recommendations

        if not is_manual_override and has_soil_metrics:
            response_data['input_metrics'] = {
                'N': n,
                'P': p,
                'K': k,
                'temperature': temp,
                'humidity': humidity,
                'ph': ph,
                'rainfall': rainfall,
                'state': raw_state,
                'district': raw_district,
                'season': raw_season,
                'year': year,
                'area': area,
            }
        else:
            response_data['input_metrics'] = {
                'state': raw_state,
                'district': raw_district,
                'season': raw_season,
                'year': year,
                'area': area,
            }

        return jsonify(response_data)

    except ValueError as ve:
        return jsonify({'error': str(ve)}), 400
    except Exception as e:
        print("Crop Pipeline Error:", str(e))
        return jsonify({'error': 'Internal ML inference error'}), 500


# ---------------------------------------------------------------------------
# Health check
# ---------------------------------------------------------------------------
@app.route('/health', methods=['GET'])
def health():
    return jsonify({'status': 'ok'})


if __name__ == '__main__':
    debug_mode = os.getenv('FLASK_DEBUG') == '1'
    app.run(port=5001, host='0.0.0.0', debug=debug_mode)
