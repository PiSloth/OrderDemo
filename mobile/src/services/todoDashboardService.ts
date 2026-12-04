import api from './api';
import { CompressedImageResult } from './imageCompressor';
import {
  TodoCommentItem,
  TodoDashboardPayload,
  TodoScope,
  TodoTaskItem,
} from '../types';

export interface CreateQuickTodoPayload {
  task: string;
  description?: string;
  todo_due_time_id?: number | null;
  requested_by_branch_id?: number | null;
  requested_by_department_id?: number | null;
  assigned_user_id?: number | null;
  due_date?: string | null;
  todo_priority_id?: number | null;
  estimated_minutes?: number | null;
}

export interface CloseTodoPayload {
  note: string;
  images: CompressedImageResult[];
}

export interface CloseTodoResponse {
  message: string;
  closed: boolean;
  close_request_submitted: boolean;
  kpi_submitted: boolean;
  task: TodoTaskItem;
}

export const todoDashboardService = {
  async fetchDashboard(scope: TodoScope = 'personal'): Promise<TodoDashboardPayload> {
    const response = await api.get<TodoDashboardPayload>('/todo/dashboard', {
      params: { scope },
    });
    return response.data;
  },

  async createQuickTask(payload: CreateQuickTodoPayload): Promise<TodoTaskItem> {
    const response = await api.post<{ message: string; task: TodoTaskItem }>(
      '/todo/tasks',
      payload
    );
    return response.data.task;
  },

  async toggleComplete(taskId: number): Promise<TodoTaskItem> {
    const response = await api.patch<{ message: string; task: TodoTaskItem }>(
      `/todo/tasks/${taskId}/toggle-complete`
    );
    return response.data.task;
  },

  async closeTask(
    taskId: number,
    payload: CloseTodoPayload
  ): Promise<CloseTodoResponse> {
    const formData = new FormData();
    formData.append('status', 'success');
    formData.append('note', payload.note);

    payload.images.forEach((img, idx) => {
      formData.append('images[]', {
        uri: img.uri,
        name: img.name || `todo_evidence_${idx}.jpg`,
        type: img.type || 'image/jpeg',
      } as unknown as Blob);
    });

    const response = await api.post<CloseTodoResponse>(
      `/todo/tasks/${taskId}/close`,
      formData,
      {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
      }
    );

    return response.data;
  },

  async fetchComments(taskId: number): Promise<TodoCommentItem[]> {
    const response = await api.get<{ comments: TodoCommentItem[] }>(
      `/todo/tasks/${taskId}/comments`
    );
    return response.data.comments;
  },

  async addComment(
    taskId: number,
    comment: string
  ): Promise<{ message: string; comment: TodoCommentItem }> {
    const response = await api.post<{
      message: string;
      comment: TodoCommentItem;
    }>(`/todo/tasks/${taskId}/comments`, {
      comment,
      comment_type: 'normal',
    });
    return response.data;
  },

  async requestDueDateChange(
    taskId: number,
    payload: {
      original_due_date?: string | null;
      new_due_date: string;
      reason: string;
    }
  ): Promise<{ message: string; comment: TodoCommentItem }> {
    const response = await api.post<{
      message: string;
      comment: TodoCommentItem;
    }>(`/todo/tasks/${taskId}/comments`, {
      comment: `Requested due date change to ${payload.new_due_date}: ${payload.reason}`,
      comment_type: 'action_step',
      action_data: {
        type: 'due_date_change',
        original_due_date: payload.original_due_date ?? null,
        new_due_date: payload.new_due_date,
        reason: payload.reason,
      },
    });
    return response.data;
  },
};
