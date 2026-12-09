import React, { useEffect, useLayoutEffect, useState } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";
import { Image, type ImageProps } from "expo-image";
import { acquireLocalEventCover, isManagedLocalEventCover } from "@/lib/events/localEventCoverOwnership";
import { createLocalEventCoverReader } from "@/lib/events/localEventCoverDraft";

type Reader = ReturnType<typeof createLocalEventCoverReader>;

export default function LocalEventCoverPreview({ uri, style, transition, blurRadius, cachePolicy }: {
  uri: string; style: ImageProps["style"]; transition?: ImageProps["transition"]; blurRadius?: number; cachePolicy?: ImageProps["cachePolicy"];
}) {
  const managed = isManagedLocalEventCover(uri);
  const [reader, setReader] = useState<Reader | null>(null);
  const visible = reader?.active && reader.uri === uri ? reader : null;
  useEffect(() => {
    if (!managed) return;
    let current = true;
    let owned: Reader | null = null;
    void acquireLocalEventCover(uri).then(lease => {
      if (!lease) return;
      owned = createLocalEventCoverReader(lease);
      if (!current) { owned.close(); return; }
      setReader(owned);
    }).catch(() => undefined);
    return () => { current = false; owned?.close(); };
  }, [uri, managed]);
  useLayoutEffect(() => {
    visible?.display();
  }, [visible]);

  if (managed && !visible) return <View style={style as StyleProp<ViewStyle>} />;
  return <Image key={uri} source={{ uri }} style={style} contentFit="cover" transition={transition} blurRadius={blurRadius} cachePolicy={cachePolicy}
    onLoad={() => visible?.settle()} onError={() => visible?.settle()} />;
}
