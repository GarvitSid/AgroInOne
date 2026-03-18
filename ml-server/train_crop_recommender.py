import os
import joblib
import numpy as np
import pandas as pd
from sklearn.calibration import CalibratedClassifierCV
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import accuracy_score, classification_report
from sklearn.model_selection import cross_val_score, train_test_split

def main():
    dataset_path = 'Crop_recommendation.csv'
    if not os.path.exists(dataset_path):
        raise FileNotFoundError(f"Dataset '{dataset_path}' not found in current directory.")

    print(f"Loading dataset from {dataset_path}...")
    df = pd.read_csv(dataset_path)
    print(f"Loaded {len(df)} rows with columns: {list(df.columns)}")

    feature_cols = ['N', 'P', 'K', 'temperature', 'humidity', 'ph', 'rainfall']
    target_col = 'label'

    X = df[feature_cols]
    y = df[target_col].str.strip().str.title()

    unique_crops = sorted(y.unique())
    print(f"Target classes count: {len(unique_crops)} crops: {unique_crops}")

    # Stratified Train/Test Split (80/20)
    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.2, random_state=42, stratify=y
    )

    print("\nTraining Calibrated RandomForestClassifier (n_estimators=100, sigmoid calibration)...")
    base_rf = RandomForestClassifier(
        n_estimators=100,
        max_depth=16,
        min_samples_split=2,
        min_samples_leaf=1,
        random_state=42,
        n_jobs=-1,
    )
    eval_clf = CalibratedClassifierCV(estimator=base_rf, method='sigmoid', cv=5)
    eval_clf.fit(X_train, y_train)

    # Evaluation
    y_pred = eval_clf.predict(X_test)
    test_acc = accuracy_score(y_test, y_pred)
    cv_scores = cross_val_score(base_rf, X, y, cv=5)

    print("\n================ Model Evaluation ================")
    print(f"Calibrated Test Accuracy: {test_acc * 100:.2f}%")
    print(f"Base RF 5-Fold CV Accuracy: {cv_scores.mean() * 100:.2f}% (+/- {cv_scores.std() * 100:.2f}%)")
    print("\nClassification Report:")
    print(classification_report(y_test, y_pred))

    # Fit production calibrated classifier on full dataset
    final_rf = RandomForestClassifier(
        n_estimators=100,
        max_depth=16,
        min_samples_split=2,
        min_samples_leaf=1,
        random_state=42,
        n_jobs=-1,
    )
    clf = CalibratedClassifierCV(estimator=final_rf, method='sigmoid', cv=5)
    clf.fit(X, y)

    # Per-crop standardized feature profiles for OOD detection & smooth regional tie-breaking
    class_means = {}
    class_stds = {}
    for crop_name in clf.classes_:
        subset = X[y == crop_name]
        class_means[str(crop_name)] = [float(v) for v in subset[feature_cols].mean().values]
        class_stds[str(crop_name)] = [max(float(v), 1e-3) for v in subset[feature_cols].std(ddof=0).values]

    feature_bounds = {
        col: {'min': float(X[col].min()), 'max': float(X[col].max())}
        for col in feature_cols
    }

    # Save serialized model
    os.makedirs('models', exist_ok=True)
    model_output_path = os.path.join('models', 'crop_recommender_v1.joblib')
    joblib.dump(clf, model_output_path)
    print(f"Saved recommender model to: {model_output_path}")

    # Also save metadata with expected feature names, class list, and agronomic profiles
    metadata = {
        'feature_names': feature_cols,
        'classes': list(clf.classes_),
        'test_accuracy': float(test_acc),
        'class_means': class_means,
        'class_stds': class_stds,
        'feature_bounds': feature_bounds,
    }
    meta_path = os.path.join('models', 'crop_recommender_meta.joblib')
    joblib.dump(metadata, meta_path)
    print(f"Saved metadata to: {meta_path}")
    print("Crop Recommender training completed successfully.")

if __name__ == '__main__':
    main()
