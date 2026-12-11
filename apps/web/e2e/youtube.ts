import type { Page } from "playwright";

// Exercise YouTubeSource and the real iframe layout without external video or ads.
export async function stubYouTube(page: Page, delayReady = false) {
  await page.addInitScript((delayReady) => {
    class Player {
      state = 5;
      since = 0;
      position = 0;
      iframe = document.createElement("iframe");
      constructor(
        container: string,
        options: {
          events: {
            onReady(event: { target: Player }): void;
            onError(event: { data: number }): void;
            onStateChange(): void;
          };
        },
      ) {
        const previous = document.getElementById(container);
        if (!previous) throw new Error("Missing YouTube mount");
        this.iframe.id = container;
        this.iframe.title = "YouTube";
        previous.replaceWith(this.iframe);
        const data = document.documentElement.dataset;
        data.playerCount = String(Number(data.playerCount ?? 0) + 1);
        const ready = () => options.events.onReady({ target: this });
        if (delayReady)
          window.addEventListener("test:ready", ready, { once: true });
        else queueMicrotask(ready);
        window.addEventListener("test:video-error", () =>
          options.events.onError({ data: 101 }),
        );
        window.addEventListener("test:video-end", () => {
          this.state = 0;
          options.events.onStateChange();
        });
      }
      cueVideoById() {
        this.position = 0;
        this.state = 5;
      }
      playVideo() {
        this.since = performance.now();
        this.state = 1;
      }
      pauseVideo() {
        this.position = this.getCurrentTime();
        this.state = 2;
      }
      seekTo(seconds: number) {
        this.position = seconds;
        this.since = performance.now();
      }
      getCurrentTime() {
        return (
          this.position +
          (this.state === 1 ? (performance.now() - this.since) / 1000 : 0)
        );
      }
      getPlaybackRate() {
        return 1;
      }
      getPlayerState() {
        return this.state;
      }
      setVolume() {}
      mute() {}
      unMute() {}
      destroy() {
        this.iframe.remove();
      }
    }
    Object.assign(window, { YT: { Player } });
  }, delayReady);
}
