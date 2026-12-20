import { useQuery } from '@tanstack/react-query';
import { getHome } from '../api/staff';

/** The staff call list (the server returns only the calls this person may see). Shared by the jobs list, job detail and the assignment sheet. */
export const useHome = () => useQuery({ queryKey: ['home'], queryFn: getHome, refetchInterval: 20_000 });
