import { useNavigate } from "react-router";
import { useUpdateStateOptional } from "../state/update-state";
import { Button } from "./ui";

export function CheckForUpdatesButton() {
  const navigate = useNavigate();
  const updates = useUpdateStateOptional();

  return (
    <Button size="sm" onClick={() => {
      if (updates?.state.status !== "checking") void updates?.retry();
      navigate("/settings/about");
    }}>
      Check for updates
    </Button>
  );
}
