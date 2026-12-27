import { useCallback, useState } from "react";

import { ErrorToast, type ErrorNotification } from "./components/ErrorToast";
import { useAuth } from "./hooks/useAuth";
import { useTheme } from "./hooks/useTheme";
import { WorkspacePage } from "./pages/WorkspacePage";

export function App() {
  const { theme, toggleTheme } = useTheme();
  const { user, signIn, signOut } = useAuth();
  const [errorNotification, setErrorNotification] =
    useState<ErrorNotification | null>(null);

  const showError = useCallback((message: string) => {
    setErrorNotification({ id: Date.now(), message });
  }, []);

  const dismissError = useCallback(() => {
    setErrorNotification(null);
  }, []);

  return (
    <>
      <ErrorToast error={errorNotification} onDismiss={dismissError} />
      <WorkspacePage
        user={user}
        theme={theme}
        onToggleTheme={toggleTheme}
        onLogin={signIn}
        onLogout={() => void signOut()}
        onError={showError}
      />
    </>
  );
}

export default App;
