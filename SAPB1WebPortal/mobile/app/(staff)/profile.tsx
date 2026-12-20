import { useAuth } from '../../src/auth/AuthProvider';
import { ProfileScreen } from '../../src/components/ProfileScreen';
export default function Profile() {
  const { session } = useAuth();
  const s = session?.kind === 'staff' ? session : null;
  return <ProfileScreen name={s?.username ?? ''} lines={[['Company', s?.companyName], ['Role', s?.role], ['View', s?.mode === 'admin' ? 'Company / administrator' : 'Technician']]} />;
}
