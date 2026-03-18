import os
import joblib
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer, TransformedTargetRegressor
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.metrics import mean_absolute_error, r2_score, root_mean_squared_error
from sklearn.model_selection import KFold, train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import TargetEncoder


def build_pipeline() -> Pipeline:
    cat_cols = ['State', 'District', 'Crop', 'Season']
    cv_splitter = KFold(n_splits=5, shuffle=True, random_state=42)

    preprocessor = ColumnTransformer(
        transformers=[
            ('cat', TargetEncoder(target_type='continuous', cv=cv_splitter), cat_cols),
            ('num', 'passthrough', ['Year']),
        ]
    )

    regressor = TransformedTargetRegressor(
        regressor=HistGradientBoostingRegressor(
            max_iter=200,
            max_depth=10,
            learning_rate=0.08,
            random_state=42,
        ),
        func=np.log1p,
        inverse_func=np.expm1,
    )

    return Pipeline([
        ('preprocessor', preprocessor),
        ('regressor', regressor),
    ])


def main():
    try:
        df = pd.read_csv('crop_data.csv')
    except FileNotFoundError:
        print("Error: 'crop_data.csv' not found. Run clean_data.py first.")
        raise

    if 'Yield' not in df.columns:
        df = df[(df['Area'] > 0) & (df['Production'] > 0)].copy()
        df['Yield'] = df['Production'] / df['Area']

    print(f"Loaded {len(df)} rows from crop_data.csv")

    feature_cols = ['State', 'District', 'Crop', 'Year', 'Season']
    X = df[feature_cols]
    y = df['Yield']

    # Holdout 80/20 evaluation before final full-data fit
    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.2, random_state=42
    )

    eval_pipe = build_pipeline()
    eval_pipe.fit(X_train, y_train)
    y_pred = np.maximum(0.0, eval_pipe.predict(X_test))

    test_r2 = float(r2_score(y_test, y_pred))
    test_mae = float(mean_absolute_error(y_test, y_pred))
    test_rmse = float(root_mean_squared_error(y_test, y_pred))

    print("\n================ Stage 2 Holdout Evaluation (Yield t/ha) ================")
    print(f"Test R²:   {test_r2:.4f}")
    print(f"Test MAE:  {test_mae:.3f} t/ha")
    print(f"Test RMSE: {test_rmse:.3f} t/ha")

    # Fit production pipeline on full cleaned dataset
    print("\nTraining final Stage 2 Yield pipeline on full cleaned dataset...")
    final_pipe = build_pipeline()
    final_pipe.fit(X, y)

    os.makedirs('models', exist_ok=True)
    model_path = os.path.join('models', 'crop_model_v1.joblib')
    joblib.dump(final_pipe, model_path)

    # Build historical co-occurrence priors for Stage-1 regional filtering & Stage-2 support warnings
    district_season_crop_counts = {}
    for (st, dist, sea, crop), grp in df.groupby(['State', 'District', 'Season', 'Crop']):
        district_season_crop_counts[f"{st}|{dist}|{sea}|{crop}"] = {
            'rows': int(len(grp)),
            'mean_yield': round(float(grp['Yield'].mean()), 2),
        }

    state_season_crop_stats = {}
    for (st, sea, crop), grp in df.groupby(['State', 'Season', 'Crop']):
        ss_key = f"{st}|{sea}"
        state_season_crop_stats.setdefault(ss_key, {})[crop] = {
            'rows': int(len(grp)),
            'total_area': round(float(grp['Area'].sum()), 1),
            'mean_yield': round(float(grp['Yield'].mean()), 2),
        }

    state_crop_rows = {
        f"{st}|{crop}": int(cnt)
        for (st, crop), cnt in df.groupby(['State', 'Crop']).size().items()
    }

    meta = {
        'feature_names': feature_cols,
        'known_states': sorted(df['State'].unique().tolist()),
        'known_districts': sorted(df['District'].unique().tolist()),
        'known_crops': sorted(df['Crop'].unique().tolist()),
        'known_seasons': sorted(df['Season'].unique().tolist()),
        'year_min': int(df['Year'].min()),
        'year_max': int(df['Year'].max()),
        'test_r2': round(test_r2, 4),
        'test_mae_t_per_ha': round(test_mae, 3),
        'test_rmse_t_per_ha': round(test_rmse, 3),
        'district_season_crop_counts': district_season_crop_counts,
        'state_season_crop_stats': state_season_crop_stats,
        'state_crop_rows': state_crop_rows,
    }
    meta_path = os.path.join('models', 'crop_model_meta.joblib')
    joblib.dump(meta, meta_path)

    size_kb = os.path.getsize(model_path) / 1024.0
    print(f"Saved: {model_path} ({size_kb:.1f} KB)")
    print(f"Saved: {meta_path}")


if __name__ == '__main__':
    main()
