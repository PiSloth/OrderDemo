import { useCallback, useEffect, useState } from 'react';
import { trainingService } from '../services/trainingService';
import { getApiErrorMessage } from '../services/api';
import { MySkillPerformanceResponse } from '../types';

export function useMySkillPerformance() {
  const [data, setData] = useState<MySkillPerformanceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);

    try {
      const payload = await trainingService.fetchMySkillPerformance();
      setData(payload);
    } catch (err) {
      setError(
        getApiErrorMessage(err, 'Unable to load your skill & performance data.')
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load(false);
  }, [load]);

  const refresh = useCallback(() => {
    load(true);
  }, [load]);

  return {
    data,
    loading,
    refreshing,
    error,
    refresh,
  };
}
