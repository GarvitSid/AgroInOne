import apiClient from './axiosConfig';

export const getPredictCropOptions = async () => {
  const { data } = await apiClient.request('/predict/options', { method: 'GET' });
  return data;
};

export const PredictCrop = async (inputData) => {
  const { data } = await apiClient.request('/predict/crop', {
    method: 'POST',
    body: JSON.stringify(inputData),
    timeoutMs: 30000,
  });
  return data;
};

export const RecommendCrop = async (inputData) => {
  const { data } = await apiClient.request('/predict/recommend', {
    method: 'POST',
    body: JSON.stringify(inputData),
    timeoutMs: 30000,
  });
  return data;
};
