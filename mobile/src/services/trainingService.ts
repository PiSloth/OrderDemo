import api from './api';
import { MySkillPerformanceResponse } from '../types';

export const trainingService = {
  async fetchMySkillPerformance(): Promise<MySkillPerformanceResponse> {
    const response = await api.get<MySkillPerformanceResponse>(
      '/training/my-trainings'
    );
    return response.data;
  },
};
