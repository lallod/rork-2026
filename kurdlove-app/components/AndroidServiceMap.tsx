import React, { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Linking, Platform, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { MapPin, Minus, Plus } from "lucide-react-native";
import { LocalizedText as Text, LocalizedTouchableOpacity as Button } from "@/components/LocalizedText";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTheme } from "@/contexts/ThemeContext";
import {
  fitLocations, MAX_ZOOM, MIN_ZOOM, moveCamera, projectLocation, screenPoint,
  TILE_SIZE, visibleTiles, type MapSize,
} from "@/lib/services/visibleMapTiles";

type Point = { id: string; label: string; latitude: number; longitude: number };
type Props = {
  points: Point[];
  onProviderPress?: (id: string) => void;
  onUnavailableChange?: (unavailable: boolean) => void;
};

const headers = { "User-Agent": "KurdLove/1.0 (com.kurdlove.app; https://kurdlove-public.pages.dev/support/)" };

export default function AndroidServiceMap(props: Props) {
  const [size, setSize] = useState<MapSize>();
  // A changed data set or viewport needs a new fit. A normal parent render does not.
  const locations = props.points.map(p => [p.id, p.latitude, p.longitude]);
  return (
    <View style={styles.frame} onLayout={({ nativeEvent: { layout } }) => {
      const width = Math.round(layout.width);
      const height = Math.round(layout.height);
      if (width && height) setSize({ width, height });
    }}>
      {size && props.points.length > 0 && <MapViewport key={JSON.stringify([size, locations])} {...props} size={size} />}
    </View>
  );
}

function MapViewport({ points, size, onProviderPress, onUnavailableChange }: Props & { size: MapSize }) {
  const { colors } = useTheme();
  const { t, language } = useLanguage();
  const projected = useMemo(() => points.map(projectLocation), [points]);
  const [camera, setCamera] = useState(() => fitLocations(projected, size));
  const [failed, setFailed] = useState(false);
  const compact = size.height < 180;
  const drag = useRef(new Animated.ValueXY()).current;
  const scale = useRef(new Animated.Value(1)).current;
  const tiles = useMemo(() => visibleTiles(camera, size), [camera, size]);
  useEffect(() => { onUnavailableChange?.(failed); }, [failed, onUnavailableChange]);

  // Move the already loaded tiles during gestures. Request only the final viewport.
  const gestures = useMemo(() => Gesture.Race(
    Gesture.Pan().enabled(!compact).maxPointers(1).minDistance(6).runOnJS(true)
      .onUpdate(e => drag.setValue({ x: e.translationX, y: e.translationY }))
      .onEnd(e => setCamera(c => moveCamera(c, e.translationX, e.translationY)))
      .onFinalize(() => drag.setValue({ x: 0, y: 0 })),
    Gesture.Pinch().enabled(!compact).runOnJS(true)
      .onUpdate(e => scale.setValue(e.scale))
      .onEnd(e => setCamera(c => moveCamera(c, 0, 0, Math.log2(e.scale))))
      .onFinalize(() => scale.setValue(1)),
  ), [compact, drag, scale]);

  if (failed) {
    return (
      <View style={[styles.retry, { backgroundColor: colors.secondary }]}>
        <Text accessibilityLiveRegion="polite" style={{ color: colors.foreground }}>Map unavailable</Text>
        <Button accessibilityRole="button" style={styles.retryButton} onPress={() => setFailed(false)}>
          <Text style={{ color: colors.primary, fontWeight: "700" }}>Try again</Text>
        </Button>
      </View>
    );
  }

  return (
    <View style={styles.frame}>
      <GestureDetector gesture={gestures}>
        <Animated.View collapsable={false} style={[styles.frame, { transform: [...drag.getTranslateTransform(), { scale }] }]}>
          {tiles.map(tile => (
            <Image key={tile.id} source={{ uri: tile.uri, headers }} cachePolicy="memory-disk"
              accessible={false} pointerEvents="none" contentFit="fill" onError={() => setFailed(true)}
              style={[styles.tile, { left: tile.left, top: tile.top }]} />
          ))}
          {points.map((point, index) => {
            const position = projected[index];
            const { x, y } = screenPoint(position, camera, size);
            const same = projected.flatMap((p, i) => p.x === position.x && p.y === position.y ? [i] : []);
            const order = same.indexOf(index);
            const cols = Math.min(3, same.length);
            const left = x - 22 + (order % cols - (cols - 1) / 2) * 44;
            const top = y - 22 + (Math.floor(order / cols) - (Math.ceil(same.length / cols) - 1) / 2) * 44;
            const pin = <View style={[styles.pin, { backgroundColor: colors.primary }]}>
              <MapPin size={19} color={colors.primaryButtonText} />
            </View>;
            const style = [styles.target, { left, top }];
            return onProviderPress ? (
              <Button key={point.id} testID={"service-real-map-pin-" + point.id} style={style}
                accessibilityRole="button" accessibilityLabel={t("Open map location for " + point.label)}
                onPress={() => onProviderPress(point.id)}>{pin}</Button>
            ) : <View key={point.id} style={style} pointerEvents="none">{pin}</View>;
          })}
        </Animated.View>
      </GestureDetector>
      {!compact && <View style={[styles.zoom, { backgroundColor: colors.card }]}>
        {[1, -1].map(step => {
          const Icon = step === 1 ? Plus : Minus;
          const disabled = camera.zoom === (step === 1 ? MAX_ZOOM : MIN_ZOOM);
          const label = language === "ckb" ? (step === 1 ? "نزیککردنەوە" : "دوورکردنەوە") : (step === 1 ? "Zoom in" : "Zoom out");
          return <Button key={step} accessibilityRole="button" accessibilityLabel={label}
            disabled={disabled} accessibilityState={{ disabled }} style={styles.control}
            onPress={() => setCamera(c => moveCamera(c, 0, 0, step))}>
            <Icon size={21} color={disabled ? colors.mutedForeground : colors.foreground} />
          </Button>;
        })}
      </View>}
      <Button accessibilityRole="link" style={[styles.credit, compact ? { top: 0 } : { bottom: 0 }]}
        onPress={() => { void Linking.openURL("https://www.openstreetmap.org/copyright").catch(() => undefined); }}>
        <Text translate={false} style={styles.creditText}>© OpenStreetMap contributors</Text>
      </Button>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { ...StyleSheet.absoluteFill, overflow: "hidden", ...(Platform.OS === "web" ? { writingDirection: "ltr" as const } : { direction: "ltr" as const }) },
  tile: { position: "absolute", width: TILE_SIZE, height: TILE_SIZE },
  target: { position: "absolute", width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  pin: { width: 36, height: 36, borderRadius: 18, borderWidth: 2, borderColor: "#fff", alignItems: "center", justifyContent: "center", elevation: 3 },
  zoom: { position: "absolute", right: 8, top: 10, borderRadius: 10, elevation: 4 },
  control: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  credit: { position: "absolute", left: 0, paddingVertical: 4, paddingHorizontal: 6, backgroundColor: "#fffffff2" },
  creditText: { fontSize: 11, color: "#174938", textDecorationLine: "underline" },
  retry: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
  retryButton: { minHeight: 44, paddingHorizontal: 12, justifyContent: "center" },
});
