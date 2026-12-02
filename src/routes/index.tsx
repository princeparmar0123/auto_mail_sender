import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { APP_NAME } from "@/lib/brand";

export const Route = createFileRoute("/")({
  head: () => ({ meta: [{ title: APP_NAME }] }),
  component: Index,
});

// Internal tool: send people straight to the app (or the sign-in page).
function Index() {
  const { isAuthenticated, isLoading } = useAuth();
  const navigate = useNavigate();
  useEffect(() => {
    if (!isLoading)
      navigate({
        to: isAuthenticated ? "/dashboard" : "/login",
        replace: true,
      });
  }, [isLoading, isAuthenticated, navigate]);
  return (
    <div className="grid min-h-screen place-items-center bg-background">
      <Loader2 className="size-5 animate-spin text-muted-foreground" />
    </div>
  );
}
