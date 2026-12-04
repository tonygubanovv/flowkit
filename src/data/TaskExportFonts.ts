import baseCss from '../styles/Base.css?raw';
import license from '../../public/fonts/OFL.txt?raw';

const fonts: Record<string, URL> = {
  'onest-cyrillic-ext.woff2': new URL('../../public/fonts/onest-cyrillic-ext.woff2', import.meta.url),
  'onest-cyrillic.woff2': new URL('../../public/fonts/onest-cyrillic.woff2', import.meta.url),
  'onest-latin-ext.woff2': new URL('../../public/fonts/onest-latin-ext.woff2', import.meta.url),
  'onest-latin.woff2': new URL('../../public/fonts/onest-latin.woff2', import.meta.url),
};

let cached: Promise<string> | undefined;

export const loadTaskExportFonts = (): Promise<string> => {
  if (!cached) cached = (async () => {
    let css = baseCss;
    for (const [name, url] of Object.entries(fonts)) {
      const response = await fetch(url, { signal: AbortSignal.timeout(15000), credentials: 'omit' });
      if (!response.ok) throw new Error('Не удалось встроить шрифт. Обновите страницу и повторите экспорт.');
      const blob = await response.blob();
      const data = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = reject;
          reader.readAsDataURL(blob);
      });
      css = css.replace(`/fonts/${name}`, data);
    }
    return `/* ${license.replace(/\*\//g, '* /')} */\n${css}`;
  })().catch(() => {
    cached = undefined;
    throw new Error('Не удалось встроить шрифт. Обновите страницу и повторите экспорт.');
  });
  return cached;
};
