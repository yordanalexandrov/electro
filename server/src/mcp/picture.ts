// SVG markup of the shared drawings as a PNG, with the fonts of the app from npm: the system ones are not
// read, so a picture is the same on every machine and in the Docker image, which has none.
import { createRequire } from 'node:module';
import { renderAsync } from '@resvg/resvg-js';

// whole TTF files: resvg does not read the woff of @fontsource, which the browser gets
const FONTS = [
  '@expo-google-fonts/ibm-plex-sans/400Regular/IBMPlexSans_400Regular.ttf',
  '@expo-google-fonts/ibm-plex-sans/600SemiBold/IBMPlexSans_600SemiBold.ttf',
  '@expo-google-fonts/ibm-plex-mono/400Regular/IBMPlexMono_400Regular.ttf',
  '@expo-google-fonts/ibm-plex-mono/600SemiBold/IBMPlexMono_600SemiBold.ttf',
].map((file) => createRequire(import.meta.url).resolve(file));

/** `markup` drawn W × H px. */
export async function toPng(markup: string, W: number, H: number): Promise<Uint8Array> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${markup}</svg>`;
  return (await renderAsync(svg, { font: { loadSystemFonts: false, fontFiles: FONTS, defaultFontFamily: 'IBM Plex Sans' } })).asPng();
}
