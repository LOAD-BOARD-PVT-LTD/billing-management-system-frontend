'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCan } from '@/features/permissions/hooks/useCan';
import { administrationKeys } from '@/lib/query/query-keys';
import { createUser, fetchUsers, updateUser } from '../services/users.service';
import type { UserFields, UserUpdateFields } from '../types/user.types';

const USERS_QUERY_KEY = administrationKeys.users();
const PROJECTED_USERS_QUERY_KEY = [...USERS_QUERY_KEY, 'projected'] as const;
const EMPTY_USERS: Awaited<ReturnType<typeof fetchUsers>> = [];

export function useUsers(options?: { enabled?: boolean; useProjectedList?: boolean }) {
  const queryClient = useQueryClient();
  const canReadUsers = useCan('UserResource', 'READ');
  const useProjectedList = options?.useProjectedList === true;
  const enabled = (options?.enabled ?? true) && canReadUsers;
  const queryKey = useProjectedList ? PROJECTED_USERS_QUERY_KEY : USERS_QUERY_KEY;
  const query = useQuery({
    queryKey,
    queryFn: () => fetchUsers({ useProjectedList }),
    enabled,
  });
  const createMutation = useMutation({
    mutationFn: createUser,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: USERS_QUERY_KEY }),
  });
  const updateMutation = useMutation({
    mutationFn: ({ id, fields }: { id: string; fields: UserUpdateFields }) => updateUser(id, fields),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: USERS_QUERY_KEY }),
  });

  return {
    records: query.data ?? EMPTY_USERS,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isCreating: createMutation.isPending,
    isUpdating: updateMutation.isPending,
    error: query.error instanceof Error
      ? query.error.message
      : createMutation.error instanceof Error
        ? createMutation.error.message
        : updateMutation.error instanceof Error
          ? updateMutation.error.message
          : null,
    create: (fields: UserFields) => createMutation.mutateAsync(fields),
    update: (id: string, fields: UserUpdateFields) => updateMutation.mutateAsync({ id, fields }),
    reload: () => query.refetch(),
  };
}
