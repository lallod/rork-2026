import React, { useMemo } from "react";
import { Platform, StyleSheet, View, type ViewStyle } from "react-native";
import { requireOptionalNativeModule } from "expo-modules-core";
import { LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text } from "@/components/LocalizedText";
import { MapPin } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { type ServiceProvider } from "@/types/domain";
import { getServiceMapInfo } from "@/lib/services/mapInfo";
import AndroidServiceMap from "@/components/AndroidServiceMap";

declare const require: (moduleName: string) => unknown;

type ServiceMapCanvasProps = {
  providers: ServiceProvider[];
  selectedProviderId?: string;
  onProviderPress?: (providerId: string) => void;
  onUnavailableChange?: (unavailable: boolean) => void;
};

type MapPoint = {
  id: string;
  label: string;
  latitude: number;
  longitude: number;
};

type MapBounds = {
  bottom: number;
  left: number;
  right: number;
  top: number;
};

type WebPinPosition = {
  clusterIndex: number;
  left: number;
  offsetX: number;
  offsetY: number;
  top: number;
};

type NativeMapModule = {
  default: React.ComponentType<Record<string, unknown>>;
  Marker: React.ComponentType<Record<string, unknown>>;
};

function getMapPoints(providers: ServiceProvider[]) {
  return providers
    .map((provider): MapPoint | null => {
      const info = getServiceMapInfo(provider.location);
      if (typeof info.latitude !== "number" || typeof info.longitude !== "number") {
        return null;
      }

      return {
        id: provider.id,
        label: provider.businessName,
        latitude: info.latitude,
        longitude: info.longitude,
      };
    })
    .filter((point): point is MapPoint => Boolean(point));
}

function getBounds(points: MapPoint[], selectedPoint?: MapPoint): MapBounds {
  const visiblePoints = selectedPoint ? [selectedPoint] : points;
  const latitudes = visiblePoints.map((point) => point.latitude);
  const longitudes = visiblePoints.map((point) => point.longitude);
  const minLatitude = Math.min(...latitudes);
  const maxLatitude = Math.max(...latitudes);
  const minLongitude = Math.min(...longitudes);
  const maxLongitude = Math.max(...longitudes);
  const latitudePadding = Math.max((maxLatitude - minLatitude) * 0.8, 0.05);
  const longitudePadding = Math.max((maxLongitude - minLongitude) * 0.8, 0.08);

  return {
    bottom: minLatitude - latitudePadding,
    left: minLongitude - longitudePadding,
    right: maxLongitude + longitudePadding,
    top: maxLatitude + latitudePadding,
  };
}

function getNativeRegion(points: MapPoint[], selectedProviderId?: string) {
  const selectedPoint = points.find((point) => point.id === selectedProviderId);
  if (selectedPoint) {
    return {
      latitude: selectedPoint.latitude,
      longitude: selectedPoint.longitude,
      latitudeDelta: 0.08,
      longitudeDelta: 0.08,
    };
  }

  const latitude = points.reduce((sum, point) => sum + point.latitude, 0) / points.length;
  const longitude = points.reduce((sum, point) => sum + point.longitude, 0) / points.length;
  const latitudeSpread = Math.max(...points.map((point) => point.latitude)) - Math.min(...points.map((point) => point.latitude));
  const longitudeSpread = Math.max(...points.map((point) => point.longitude)) - Math.min(...points.map((point) => point.longitude));

  return {
    latitude,
    longitude,
    latitudeDelta: Math.max(latitudeSpread * 1.8, 0.12),
    longitudeDelta: Math.max(longitudeSpread * 1.8, 0.12),
  };
}

function toPercent(value: number, min: number, max: number) {
  if (max === min) return 50;
  return ((value - min) / (max - min)) * 100;
}

function getPointClusterKey(point: MapPoint) {
  return `${point.latitude.toFixed(4)}:${point.longitude.toFixed(4)}`;
}

function getClusterOffset(index: number, total: number) {
  if (total <= 1) {
    return { offsetX: 0, offsetY: 0 };
  }

  const columns = Math.ceil(Math.sqrt(total));
  const rows = Math.ceil(total / columns);
  const column = index % columns;
  const row = Math.floor(index / columns);
  const spacing = 48;

  return {
    offsetX: (column - (columns - 1) / 2) * spacing,
    offsetY: (row - (rows - 1) / 2) * spacing,
  };
}

function getWebPinPositions(points: MapPoint[], bounds: MapBounds) {
  const groups = new Map<string, MapPoint[]>();
  points.forEach((point) => {
    const key = getPointClusterKey(point);
    groups.set(key, [...(groups.get(key) ?? []), point]);
  });

  const positions = new Map<string, WebPinPosition>();
  groups.forEach((group) => {
    group.forEach((point, clusterIndex) => {
      const { offsetX, offsetY } = getClusterOffset(clusterIndex, group.length);
      positions.set(point.id, {
        clusterIndex,
        left: toPercent(point.longitude, bounds.left, bounds.right),
        offsetX,
        offsetY,
        top: 100 - toPercent(point.latitude, bounds.bottom, bounds.top),
      });
    });
  });

  return positions;
}

function getNativeMapModule() {
  if (Platform.OS === "web") return null;
  try {
    // Missing Android metadata crashes during native mounting, beyond a React error boundary.
    if (Platform.OS === "android") {
      const capability = requireOptionalNativeModule<{ googleMapsConfigured: boolean }>("KurdLoveMapCapabilities");
      if (capability?.googleMapsConfigured !== true) return null;
    }
    return require("react-native-maps") as NativeMapModule;
  } catch {
    return null;
  }
}

export function isServiceMapAvailable() {
  return Platform.OS === "web" || Platform.OS === "android" || getNativeMapModule() !== null;
}

function EmptyMap({ unavailable = false }: { unavailable?: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.emptyMap, { backgroundColor: colors.secondary }]}>
      <MapPin size={24} color={colors.mutedForeground} />
      <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
        {unavailable ? "Map unavailable" : "No physical location available"}
      </Text>
    </View>
  );
}

function WebMap({ points, selectedProviderId, onProviderPress }: { points: MapPoint[]; selectedProviderId?: string; onProviderPress?: (providerId: string) => void }) {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const selectedPoint = points.find((point) => point.id === selectedProviderId);
  const bounds = getBounds(points, selectedPoint);
  const pinPositions = getWebPinPositions(points, bounds);
  const iframeSource = selectedPoint
    ? `https://www.openstreetmap.org/export/embed.html?bbox=${bounds.left}%2C${bounds.bottom}%2C${bounds.right}%2C${bounds.top}&layer=mapnik&marker=${selectedPoint.latitude}%2C${selectedPoint.longitude}`
    : `https://www.openstreetmap.org/export/embed.html?bbox=${bounds.left}%2C${bounds.bottom}%2C${bounds.right}%2C${bounds.top}&layer=mapnik`;

  return (
    <View style={styles.container}>
      {React.createElement("iframe", {
        "aria-label": t("OpenStreetMap service locations"),
        loading: "lazy",
        referrerPolicy: "no-referrer-when-downgrade",
        src: iframeSource,
        style: webIframeStyle,
        title: t("Service locations map"),
      })}
      {points.map((point) => {
        const position = pinPositions.get(point.id);
        const left = position?.left ?? toPercent(point.longitude, bounds.left, bounds.right);
        const top = position?.top ?? 100 - toPercent(point.latitude, bounds.bottom, bounds.top);
        const selected = point.id === selectedProviderId;
        const pinDynamicStyle: ViewStyle = {
            left: `${left}%` as ViewStyle["left"],
            top: `${top}%` as ViewStyle["top"],
            backgroundColor: selected ? colors.primary : colors.card,
            borderColor: selected ? colors.primaryButtonText : colors.primary,
            transform: [{ translateX: position?.offsetX ?? 0 }, { translateY: position?.offsetY ?? 0 }],
            zIndex: selected ? 20 : 3 + (position?.clusterIndex ?? 0),
          };
        const pinStyle = [styles.pin, pinDynamicStyle];

        if (!onProviderPress) {
          return (
            <View
              key={point.id}
              testID={`service-real-map-pin-${point.id}`}
              accessibilityLabel={t(`${point.label} map location`)}
              style={pinStyle}
            >
              <MapPin size={selected ? 18 : 15} color={selected ? colors.primaryButtonText : colors.primary} />
            </View>
          );
        }

        return (
          <TouchableOpacity
            key={point.id}
            testID={`service-real-map-pin-${point.id}`}
            accessibilityRole="button"
            accessibilityLabel={`Open ${point.label} on map`}
            style={pinStyle}
            activeOpacity={0.78}
            onPress={() => onProviderPress(point.id)}
          >
            <MapPin size={selected ? 18 : 15} color={selected ? colors.primaryButtonText : colors.primary} />
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

function NativeMap({ points, selectedProviderId, onProviderPress }: { points: MapPoint[]; selectedProviderId?: string; onProviderPress?: (providerId: string) => void }) {
  const { colors } = useTheme();
  const nativeMapModule = getNativeMapModule();

  if (!nativeMapModule) {
    return <EmptyMap unavailable />;
  }

  const MapView = nativeMapModule.default;
  const Marker = nativeMapModule.Marker;

  return React.createElement(
    MapView,
    {
      style: StyleSheet.absoluteFill,
      initialRegion: getNativeRegion(points, selectedProviderId),
    },
    points.map((point) =>
      React.createElement(Marker, {
        key: point.id,
        coordinate: { latitude: point.latitude, longitude: point.longitude },
        title: point.label,
        pinColor: point.id === selectedProviderId ? colors.primary : colors.accent,
        onPress: onProviderPress ? () => onProviderPress(point.id) : undefined,
      }),
    ),
  );
}

export default function ServiceMapCanvas({ providers, selectedProviderId, onProviderPress, onUnavailableChange }: ServiceMapCanvasProps) {
  const points = useMemo(() => getMapPoints(providers), [providers]);

  if (points.length === 0) {
    return <EmptyMap />;
  }

  if (Platform.OS === "web") {
    return <WebMap points={points} selectedProviderId={selectedProviderId} onProviderPress={onProviderPress} />;
  }

  if (Platform.OS === "android" && !getNativeMapModule()) {
    return <AndroidServiceMap points={points} onProviderPress={onProviderPress} onUnavailableChange={onUnavailableChange} />;
  }

  return <NativeMap points={points} selectedProviderId={selectedProviderId} onProviderPress={onProviderPress} />;
}

const styles = StyleSheet.create({
  container: { ...StyleSheet.absoluteFill },
  emptyMap: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", gap: 8 },
  emptyText: { fontSize: 12, fontWeight: "800" as const },
  pin: {
    position: "absolute",
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: -22,
    marginTop: -22,
    zIndex: 3,
  },
});

const webIframeStyle: React.CSSProperties = {
  border: "0",
  height: "100%",
  left: 0,
  position: "absolute",
  top: 0,
  width: "100%",
};
