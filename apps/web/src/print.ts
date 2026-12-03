// Printing. In the desktop app the page is made into a PDF and opened in the PDF viewer (Electron
// has no print preview); in a browser it is the browser's own print, with its preview.
type Desktop = { print: (name: string) => Promise<void> };

export function printPage(name: string) {
  const desktop = (window as unknown as { courtFlowDesktop?: Desktop }).courtFlowDesktop;
  if (desktop) void desktop.print(name);
  else window.print();
}
