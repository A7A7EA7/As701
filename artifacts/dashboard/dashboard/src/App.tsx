import { Switch, Route, Router as WouterRouter, useLocation } from "wouter";
import { QueryClient, QueryClientProvider, QueryCache, MutationCache } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { setExtraHeadersGetter } from "@workspace/api-client-react";
import NotFound from "@/pages/not-found";
import { useEffect } from "react";
import { toast } from "sonner";

// Pages
import { Login } from "./pages/login";
import { Dashboard } from "./pages/dashboard";
import { Links } from "./pages/links";
import { Broadcast } from "./pages/broadcast";
import { Layout } from "./components/layout";

// Auth Setup
setExtraHeadersGetter(() => {
  const pw = localStorage.getItem("admin_password");
  return pw ? { "x-admin-password": pw } : null;
});

// Handle 401 globally
const handleAuthError = (error: any) => {
  if (error?.status === 401 || error?.response?.status === 401 || error?.message?.includes("401")) {
    localStorage.removeItem("admin_password");
    window.location.href = "/login";
  }
};

const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: handleAuthError,
  }),
  mutationCache: new MutationCache({
    onError: handleAuthError,
  }),
});

function ProtectedRoute({ component: Component }: { component: any }) {
  const [location, setLocation] = useLocation();
  const isAuthenticated = !!localStorage.getItem("admin_password");

  useEffect(() => {
    if (!isAuthenticated) {
      setLocation("/login");
    }
  }, [isAuthenticated, setLocation]);

  if (!isAuthenticated) return null;

  return (
    <Layout>
      <Component />
    </Layout>
  );
}

function Router() {
  return (
    <Switch>
      <Route path="/login" component={Login} />
      <Route path="/">
        <ProtectedRoute component={Dashboard} />
      </Route>
      <Route path="/links">
        <ProtectedRoute component={Links} />
      </Route>
      <Route path="/broadcast">
        <ProtectedRoute component={Broadcast} />
      </Route>
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
          <Router />
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
