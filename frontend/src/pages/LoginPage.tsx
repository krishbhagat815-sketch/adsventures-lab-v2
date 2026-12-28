import { UserLoginPage } from './UserLoginPage';

/** Legacy shim kept for backward compatibility — delegates directly to separated UserLoginPage. */
export function LoginPage() {
  return (
    <UserLoginPage
      onSuccess={(redirectPath) => {
        window.location.href = redirectPath;
      }}
      onGoAdminLogin={() => {
        window.location.href = '/admin/login';
      }}
    />
  );
}
