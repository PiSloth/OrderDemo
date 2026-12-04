import api from './api';
import { CompressedImageResult } from './imageCompressor';
import {
  KpiApprovalsResponse,
  KpiTasksResponse,
  TaskInstance,
} from '../types';

export interface SubmissionPhotoItem extends CompressedImageResult {
  title?: string;
  remark?: string;
}

export interface SubmitTaskPayload {
  remark: string;
  images: SubmissionPhotoItem[];
}

export const taskService = {
  async list(
    month?: string,
    page = 1,
    perPage = 20
  ): Promise<KpiTasksResponse> {
    const params: Record<string, string | number> = {
      page,
      per_page: perPage,
    };
    if (month) {
      params.month = month;
    }
    const response = await api.get<KpiTasksResponse>('/tasks', { params });
    return response.data;
  },

  async getById(id: number): Promise<TaskInstance> {
    const response = await api.get<{ task: TaskInstance }>(`/tasks/${id}`);
    return response.data.task;
  },

  async submit(id: number, payload: SubmitTaskPayload): Promise<TaskInstance> {
    const formData = new FormData();
    formData.append('remark', payload.remark);

    payload.images.forEach((img, idx) => {
      formData.append('images[]', {
        uri: img.uri,
        name: img.name || `evidence_${idx}.jpg`,
        type: img.type || 'image/jpeg',
      } as unknown as Blob);
      formData.append(`image_titles[${idx}]`, (img.title || '').trim());
      formData.append(`image_remarks[${idx}]`, (img.remark || '').trim());
    });

    const response = await api.post<{ message: string; task: TaskInstance }>(
      `/tasks/${id}/submit`,
      formData,
      {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
      }
    );

    return response.data.task;
  },

  async quickSubmit(id: number): Promise<TaskInstance> {
    const response = await api.post<{ message: string; task: TaskInstance }>(
      `/tasks/${id}/submit`,
      { remark: '' }
    );
    return response.data.task;
  },

  async listApprovals(
    page = 1,
    perPage = 20,
    month?: string,
    userId?: number | null
  ): Promise<KpiApprovalsResponse> {
    const params: Record<string, string | number> = {
      page,
      per_page: perPage,
    };
    if (month) {
      params.month = month;
    }
    if (userId) {
      params.user_id = userId;
    }
    const response = await api.get<KpiApprovalsResponse>('/kpi-approvals', {
      params,
    });
    return response.data;
  },

  async decideApproval(
    stepId: number,
    decision: 'approved' | 'rejected',
    remark?: string
  ): Promise<{ status: string; message: string }> {
    const response = await api.post<{ status: string; message: string }>(
      `/kpi-approvals/${stepId}/decide`,
      { decision, remark: remark?.trim() || '' }
    );
    return response.data;
  },
};
