// Which device a write comes from, in the words of a Версия label:
// „преди Конфликт, от телефона“ (spec #27, §4.3 т. 2). A guess from the user
// agent is enough; it is only read by people.

export type DeviceName = 'телефона' | 'таблета' | 'компютъра';

export function deviceName(ua: string): DeviceName {
  if (/iPad|Tablet/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) return 'таблета';
  if (/Mobile|iPhone|Android/i.test(ua)) return 'телефона';
  return 'компютъра';
}
