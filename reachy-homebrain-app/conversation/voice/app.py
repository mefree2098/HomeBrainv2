"""Stock Reachy app entry point for the managed HomeBrain voice runtime."""

import os
from threading import Event
from typing import Any

from reachy_homebrain.main import ReachyHomebrain
from reachy_homebrain.sdk_compat import require_sdk


class HomeBrainConversationApp(ReachyHomebrain):
    """Start voice through the same verified launcher as the companion."""

    def run(self, reachy_mini: Any, stop_event: Event) -> None:
        # Load the launcher's SDK adapters before selecting the external runtime path.
        require_sdk()
        os.environ["HOMEBRAIN_REACHY_CONVERSATION_ROOT"] = str(self._get_instance_path().parent)
        try:
            super().run(reachy_mini, stop_event)
        finally:
            os.environ.pop("HOMEBRAIN_REACHY_CONVERSATION_ROOT", None)


if __name__ == "__main__":
    app = HomeBrainConversationApp()
    try:
        app.wrapped_run()
    except KeyboardInterrupt:
        app.stop()
