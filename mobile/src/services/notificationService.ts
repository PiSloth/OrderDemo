import api from './api';
import { NotificationListResponse, TaskNotificationItem } from '../types';

export const notificationService = {
  async list(page = 1): Promise<NotificationListResponse> {
    const response = await api.get<NotificationListResponse>('/notifications', {
      params: { page },
    });
    return response.data;
  },

  async markAsRead(id: number): Promise<TaskNotificationItem> {
    const response = await api.patch<{
      message: string;
      notification: TaskNotificationItem;
    }>(`/notifications/${id}/read`);
    return response.data.notification;
  },

  async markAllAsRead(): Promise<void> {
    await api.post('/notifications/read-all');
  },

  async respondActionStep(
    commentId: number,
    action: 'accept' | 'reject'
  ): Promise<{ message: string; action_status: string }> {
    const response = await api.post<{ message: string; action_status: string }>(
      `/todo/task-comments/${commentId}/respond`,
      { action }
    );
    return response.data;
  },
};
