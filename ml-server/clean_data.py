import json
import os
import re
import pandas as pd

AGGREGATE_CROP_LABELS = {
    'Total Foodgrain',
    'Pulses Total',
    'Oilseeds Total',
}

CROP_TYPO_CLEANUP = {
    'Pome Granet': 'Pomegranate',
    'Redish': 'Radish',
    'Ribed Guard': 'Ridge Gourd',
    'Snak Guard': 'Snake Gourd',
    'Pump Kin': 'Pumpkin',
    'Arcanut (Processed)': 'Arecanut (Processed)',
    'Atcanut (Raw)': 'Arecanut (Raw)',
    'Paddy': 'Rice',
    'Lentil': 'Masoor',
}

# Average whole fresh coconut weight (~1.25 kg = 0.00125 tonnes) for rows recorded in nuts/ha
COCONUT_KG_PER_NUT_TONNES = 0.00125
# Standard Indian jute bale weight (180 kg = 0.18 tonnes) for rows recorded in bales/ha
JUTE_TONNES_PER_BALE = 0.18


def _clean_text_series(series: pd.Series) -> pd.Series:
    return (
        series.astype(str)
        .str.strip()
        .apply(lambda v: re.sub(r'\s+', ' ', v))
        .str.title()
    )


def clean_agricultural_data():
    print("Loading raw dataset...")
    try:
        df = pd.read_csv('raw_crop_production.csv')
    except FileNotFoundError:
        print("Error: 'raw_crop_production.csv' not found in ml-server/.")
        print("Download the 'Crop Production in India' dataset from Kaggle and place it here.")
        return

    print(f"Initial row count: {len(df)}")

    df = df.rename(columns={
        'State_Name': 'State',
        'District_Name': 'District',
        'Crop_Year': 'Year',
    })

    # Drop missing targets and non-positive Area / Production rows
    df = df.dropna(subset=['Production', 'Area'])
    df = df[(df['Area'] > 0) & (df['Production'] > 0)].copy()
    print(f"Row count after filtering positive Area & Production: {len(df)}")

    for col in ['State', 'District', 'Crop', 'Season']:
        df[col] = _clean_text_series(df[col])

    # Clean known dataset typos and remove aggregate summary rows
    df['Crop'] = df['Crop'].replace(CROP_TYPO_CLEANUP)
    df = df[~df['Crop'].isin(AGGREGATE_CROP_LABELS)].copy()

    # Compute Yield (tonnes/ha) and convert nut-reported Coconut rows to tonnes/ha
    df['Yield'] = df['Production'] / df['Area']
    coconut_nuts_mask = (df['Crop'] == 'Coconut') & (df['Yield'] > 100.0)
    if coconut_nuts_mask.any():
        df.loc[coconut_nuts_mask, 'Production'] = (
            df.loc[coconut_nuts_mask, 'Production'] * COCONUT_KG_PER_NUT_TONNES
        )
        df.loc[coconut_nuts_mask, 'Yield'] = (
            df.loc[coconut_nuts_mask, 'Production'] / df.loc[coconut_nuts_mask, 'Area']
        )
        print(f"Converted {int(coconut_nuts_mask.sum())} nut-unit Coconut rows to tonnes/ha.")

    # Convert bale-reported Jute rows (180 kg/bale) to tonnes/ha while preserving states already in tonnes/ha
    jute_bales_mask = (df['Crop'] == 'Jute') & (df['Yield'] > 4.0)
    if jute_bales_mask.any():
        df.loc[jute_bales_mask, 'Production'] = (
            df.loc[jute_bales_mask, 'Production'] * JUTE_TONNES_PER_BALE
        )
        df.loc[jute_bales_mask, 'Yield'] = (
            df.loc[jute_bales_mask, 'Production'] / df.loc[jute_bales_mask, 'Area']
        )
        print(f"Converted {int(jute_bales_mask.sum())} bale-unit Jute rows to tonnes/ha.")

    # Trim extreme per-crop recording anomalies (<= 99th percentile per crop)
    crop_p99 = df.groupby('Crop')['Yield'].transform(lambda s: s.quantile(0.99))
    df = df[df['Yield'] <= crop_p99].copy()
    print(f"Row count after removing extreme per-crop yield outliers: {len(df)}")

    output_filename = 'crop_data.csv'
    df.to_csv(output_filename, index=False)
    print(f"Cleaned data saved as '{output_filename}'.")

    print("Exporting dropdown vocabulary for Node.js backend...")
    districts_by_state = {
        state: sorted(group['District'].unique().tolist())
        for state, group in df.groupby('State')
    }
    options = {
        'state': sorted(df['State'].unique().tolist()),
        'district': sorted(df['District'].unique().tolist()),
        'districts_by_state': districts_by_state,
        'crop': sorted(df['Crop'].unique().tolist()),
        'season': sorted(df['Season'].unique().tolist()),
    }

    backend_data_dir = os.path.join('..', 'backend', 'data')
    os.makedirs(backend_data_dir, exist_ok=True)

    for key, values in options.items():
        filepath = os.path.join(backend_data_dir, f'{key}.json')
        with open(filepath, 'w', encoding='utf-8') as f:
            json.dump(values, f, ensure_ascii=False, indent=2)
        print(f"  Wrote {len(values)} entries -> {filepath}")

    print("\nSuccess! Run train_crop_model.py next.")


if __name__ == "__main__":
    clean_agricultural_data()
