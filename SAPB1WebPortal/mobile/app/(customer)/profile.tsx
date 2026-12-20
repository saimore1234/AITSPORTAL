import { useQuery } from '@tanstack/react-query';
import { getMe } from '../../src/api/customer';
import { ProfileScreen } from '../../src/components/ProfileScreen';
import { useAuth } from '../../src/auth/AuthProvider';
import { maskPhone } from '../../src/lib/format';
export default function Profile() {
  const { session } = useAuth();
  const me = useQuery({ queryKey: ['me'], queryFn: getMe });
  return <ProfileScreen name={me.data?.customer ?? 'Customer'} lines={[['Customer', me.data?.customer], ['Company', session?.company], ['Mobile', session?.kind === 'customer' ? maskPhone(session.customer) : null]]} />;
}
