import api from './api';
import {
  MySkillPerformanceResponse,
  TrainingInvitationDetail,
  TrainingInvitationResponse,
} from '../types';

export const trainingService = {
  async fetchMySkillPerformance(): Promise<MySkillPerformanceResponse> {
    const response = await api.get<MySkillPerformanceResponse>(
      '/training/my-trainings'
    );
    return response.data;
  },

  async fetchInvitation(token: string): Promise<TrainingInvitationDetail> {
    const response = await api.get<TrainingInvitationResponse>(
      `/training/invitations/${encodeURIComponent(token)}`
    );
    return response.data.invitation;
  },
};
