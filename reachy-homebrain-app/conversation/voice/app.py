"""Managed entry point for the stock conversation stack with HomeBrain speech output."""

from threading import Event

from reachy_mini import ReachyMini
from reachy_mini_conversation_app import huggingface_realtime
from reachy_mini_conversation_app.main import ReachyMiniConversationApp

from .speech import HomeBrainSpeechHandler


class HomeBrainConversationApp(ReachyMiniConversationApp):
    """Use the stock app's microphone, transcription, tools, and playback."""

    def run(self, reachy_mini: ReachyMini, stop_event: Event) -> None:
        # The stock app builds its handler inside run(). This entry point has
        # its own managed process, so the ordinary Conversation app keeps its handler.
        stock_handler = huggingface_realtime.HuggingFaceRealtimeHandler
        huggingface_realtime.HuggingFaceRealtimeHandler = HomeBrainSpeechHandler
        try:
            super().run(reachy_mini, stop_event)
        finally:
            huggingface_realtime.HuggingFaceRealtimeHandler = stock_handler


if __name__ == "__main__":
    app = HomeBrainConversationApp()
    try:
        app.wrapped_run()
    except KeyboardInterrupt:
        app.stop()
