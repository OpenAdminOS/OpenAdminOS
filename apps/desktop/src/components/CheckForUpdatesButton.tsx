import { useNavigate } from "react-router";
import { useUpdateStateOptional } from "../state/update-state";
import { Button } from "./ui";

const RELEASES_URL = "https://github.com/OpenAdminOS/OpenAdminOS/releases/latest";

export function CheckForUpdatesButton() {
  const navigate = useNavigate();
  const updates = useUpdateStateOptional();

  async function checkForUpdates() {
    const api = window.openAdminOS;
    const settings = await api?.getUpdateChannel().catch(() => undefined);
    if (settings?.unavailableReason) {
      await api?.openExternal(RELEASES_URL).catch(() => navigate("/settings/about"));
      return;
    }
    if (updates?.state.status !== "checking") void updates?.retry();
    navigate("/settings/about");
  }

  return (
    <Button size="sm" onClick={() => void checkForUpdates()}>
      Check for updates
    </Button>
  );
}
