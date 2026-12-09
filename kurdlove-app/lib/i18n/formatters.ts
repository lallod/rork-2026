import { DateTimeFormat as FallbackDateTimeFormat } from "@formatjs/intl-datetimeformat";
import { NumberFormat as FallbackNumberFormat } from "@formatjs/intl-numberformat";
import soraniDateData from "./format-data/ckb-date.json";
import soraniNumberData from "./format-data/ckb-number.json";
import timeZoneData from "./format-data/time-zones.json";

let dateDataReady = false;
let numberDataReady = false;

export function createAppDateFormatter(locale: string, options: Intl.DateTimeFormatOptions) {
  if (locale.split("-")[0] !== "ckb" || Intl.DateTimeFormat.supportedLocalesOf([locale]).length > 0) {
    return new Intl.DateTimeFormat(locale, options);
  }
  if (!dateDataReady) {
    FallbackDateTimeFormat.__addLocaleData(soraniDateData as unknown as Parameters<typeof FallbackDateTimeFormat.__addLocaleData>[0]);
    FallbackDateTimeFormat.__addTZData(timeZoneData);
    dateDataReady = true;
  }
  // Read the device zone each time: it may change while the app stays open.
  const timeZone = options.timeZone ?? new Intl.DateTimeFormat().resolvedOptions().timeZone;
  return new FallbackDateTimeFormat(locale, { ...options, timeZone });
}

export function createAppNumberFormatter(locale: string, options: Intl.NumberFormatOptions) {
  if (locale.split("-")[0] !== "ckb" || Intl.NumberFormat.supportedLocalesOf([locale]).length > 0) {
    return new Intl.NumberFormat(locale, options);
  }
  if (!numberDataReady) {
    FallbackNumberFormat.__addLocaleData(soraniNumberData as unknown as Parameters<typeof FallbackNumberFormat.__addLocaleData>[0]);
    numberDataReady = true;
  }
  const useGrouping = options.useGrouping === "true" || options.useGrouping === "false" ? undefined : options.useGrouping;
  return new FallbackNumberFormat(locale, { ...options, useGrouping });
}
