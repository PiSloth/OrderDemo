import api from './api';
import { CompressedImageResult } from './imageCompressor';
import {
  MySkillPerformanceResponse,
  SubmitTestResponse,
  TakeTestPayload,
  TrainingInvitationDetail,
  TrainingInvitationResponse,
  TrainingTestEvidencePhoto,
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

  async fetchTakeTest(
    assignmentId: number,
    testId: number
  ): Promise<TakeTestPayload> {
    const response = await api.get<TakeTestPayload>(
      `/training/assignments/${assignmentId}/tests/${testId}`
    );
    return response.data;
  },

  async submitTest(
    assignmentId: number,
    testId: number,
    payload: {
      answers: Record<string, unknown>;
      training_session_id?: number | null;
      auto_submitted?: boolean;
    }
  ): Promise<SubmitTestResponse> {
    const response = await api.post<SubmitTestResponse>(
      `/training/assignments/${assignmentId}/tests/${testId}/submit`,
      payload
    );
    return response.data;
  },

  async uploadTestEvidence(
    assignmentId: number,
    testId: number,
    photo: CompressedImageResult,
    questionId?: number
  ): Promise<TrainingTestEvidencePhoto> {
    const formData = new FormData();
    formData.append('photo', {
      uri: photo.uri,
      name: photo.name || `test_evidence_${Date.now()}.jpg`,
      type: photo.type || 'image/jpeg',
    } as unknown as Blob);
    if (questionId !== undefined) {
      formData.append('question_id', String(questionId));
    }

    const response = await api.post<TrainingTestEvidencePhoto>(
      `/training/assignments/${assignmentId}/tests/${testId}/upload-evidence`,
      formData,
      {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
      }
    );
    return response.data;
  },

  async deleteTestEvidence(
    assignmentId: number,
    testId: number,
    path: string
  ): Promise<void> {
    await api.delete(
      `/training/assignments/${assignmentId}/tests/${testId}/upload-evidence`,
      {
        data: { path },
      }
    );
  },
};
