declare module "animejs" {
  type AnimeParams = {
    targets?: string | Element | Element[] | NodeListOf<Element>;
    [key: string]: unknown;
  };

  interface AnimeInstance {
    pause(): void;
    play(): void;
    restart(): void;
    pauseOnComplete?: boolean;
  }

  function anime(params: AnimeParams): AnimeInstance;
  namespace anime {
    function remove(targets: string | Element | Element[] | NodeListOf<Element>): void;
  }

  export default anime;
}
