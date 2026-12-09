export {};

declare global {
  interface Window {
    avatunTheme?: {
      apply: (id: string) => void;
      preview: (palette: string, layout: string) => () => void;
      renderSelection: () => void;
      load: () => Promise<string>;
      set: (id: string) => Promise<void>;
      reset: () => Promise<void>;
    };
  }
}
