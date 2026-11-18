export type LocaleCode = string;
export type TextCatalog = Record<string, string>;

export type LocaleDefinition = {
  code: LocaleCode;
  name: string;
  direction: 'ltr' | 'rtl';
  messages: TextCatalog;
};
