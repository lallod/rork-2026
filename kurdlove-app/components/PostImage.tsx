import React from "react";
import { Image, type ImageProps } from "expo-image";
import { View } from "react-native";
import { parseProtectedPostMedia } from "@/lib/feed/postAudience";
import { usePostAccessIds } from "@/lib/feed/usePostAccess";
import { postMediaEndpoint } from "@/lib/supabase/client";

export default function PostImage({ uri, ...props }: Omit<ImageProps, "source"> & { uri: string }) {
  const reference = parseProtectedPostMedia(uri);
  const access = usePostAccessIds(reference ? [reference.postId] : []);
  if (!reference) return <Image {...props} source={{ uri }} />;
  const token = access.credential(reference.postId);
  if (!token) return <View style={props.style} />;
  return <Image {...props} key={token} cachePolicy="none" transition={0}
    source={{ uri: postMediaEndpoint(reference.postId, reference.assetId), headers: { Authorization: `Bearer ${token}` } }} />;
}
