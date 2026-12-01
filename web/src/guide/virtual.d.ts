// Made by the `electro-guide` plugin in vite.config.ts from docs/guide/*.md and GLOSSARY.md.
declare module 'virtual:guide' {
  const guide: import('./build.ts').GuideArticle[];
  export default guide;
}
