import { Platform } from "react-native";
import { Redirect, useLocalSearchParams } from "expo-router";
import { useMemo } from "react";
import React from "react";

type RedirectParamValue = string | string[];

function appendParam(queryParams: URLSearchParams, key: string, value: RedirectParamValue) {
  const values = Array.isArray(value) ? value : [value];
  values.forEach((item) => {
    if (item.trim()) {
      queryParams.append(key, item);
    }
  });
}

export function buildLegacyRedirectHref(pathname: string, params: Record<string, RedirectParamValue>) {
  const queryParams = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => appendParam(queryParams, key, value));

  if (Platform.OS === "web" && typeof window !== "undefined") {
    const webSearchParams = new URLSearchParams(window.location.search);
    webSearchParams.forEach((value, key) => {
      if (!queryParams.has(key) && value.trim()) {
        queryParams.append(key, value);
      }
    });
  }

  const query = queryParams.toString();
  return query ? `${pathname}?${query}` : pathname;
}

export function LegacyRedirect({ pathname }: { pathname: string }) {
  const params = useLocalSearchParams<Record<string, RedirectParamValue>>();
  const href = useMemo(() => buildLegacyRedirectHref(pathname, params), [params, pathname]);

  return React.createElement(Redirect, { href: href as never });
}
