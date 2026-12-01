// Made by the `electro-guide` plugin in vite.config.ts from docs/guide/*.md, the catalog of Проверки and GLOSSARY.md.
declare module 'virtual:guide' {
  const guide: import('./build.ts').GuideArticle[];
  export default guide;
}
