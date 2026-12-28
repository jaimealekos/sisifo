// Declaraciones de entorno del renderer (Vite): hojas de estilo sin tipos y métodos de la
// invitada `<webview>` de Electron. @types/react ya declara el elemento JSX como
// HTMLWebViewElement; aquí se añaden los métodos que usa GuestView.
declare module '*.css';

interface HTMLWebViewElement {
  canGoBack(): boolean;
  canGoForward(): boolean;
  goBack(): void;
  goForward(): void;
  reload(): void;
  loadURL(url: string): void;
  focus(): void;
  getURL(): string;
}
