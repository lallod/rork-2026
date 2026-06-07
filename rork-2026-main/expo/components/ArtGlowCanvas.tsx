import React, { useEffect, useRef, useMemo } from "react";
import { View, StyleSheet, Animated, Platform, useWindowDimensions } from "react-native";
import Svg, { Path, Circle, Defs, LinearGradient, Stop, RadialGradient, G } from "react-native-svg";
import { useTheme } from "@/contexts/ThemeContext";

const USE_NATIVE_DRIVER = Platform.OS !== "web";

interface ArtGlowCanvasProps {
  intensity?: "subtle" | "moderate" | "vivid";
  variant?: "flowing" | "geometric" | "sparkle" | "mixed";
  opacity?: number;
}

interface DrawPath {
  d: string;
  strokeWidth: number;
  strokeOpacity: number;
  gradientId: string;
}

interface SparkleDot {
  cx: number;
  cy: number;
  r: number;
  opacity: number;
  delay: number;
}

function buildFlowingPaths(w: number, h: number): DrawPath[] {
  const cx = w / 2;
  const cy = h / 2;
  return [
    {
      d: `M ${w * 0.05} ${h * 0.75} C ${w * 0.25} ${h * 0.55}, ${w * 0.5} ${h * 0.85}, ${w * 0.8} ${h * 0.15} S ${w * 0.95} ${h * 0.5}, ${w * 0.95} ${h * 0.5}`,
      strokeWidth: 1.8,
      strokeOpacity: 0.35,
      gradientId: "flowGrad1",
    },
    {
      d: `M ${w * 0.1} ${h * 0.3} C ${w * 0.35} ${h * 0.1}, ${w * 0.55} ${h * 0.6}, ${w * 0.7} ${h * 0.2} S ${w * 0.92} ${h * 0.8}, ${w * 0.85} ${h * 0.65}`,
      strokeWidth: 1.3,
      strokeOpacity: 0.25,
      gradientId: "flowGrad2",
    },
    {
      d: `M ${w * 0.02} ${h * 0.45} Q ${w * 0.2} ${h * 0.7}, ${w * 0.4} ${h * 0.3} T ${w * 0.6} ${h * 0.65} T ${w * 0.88} ${h * 0.3}`,
      strokeWidth: 2.2,
      strokeOpacity: 0.22,
      gradientId: "flowGrad1",
    },
    {
      d: `M ${w * 0.15} ${h * 0.9} Q ${w * 0.4} ${h * 0.4}, ${w * 0.65} ${h * 0.85} T ${w * 0.98} ${h * 0.4}`,
      strokeWidth: 1.5,
      strokeOpacity: 0.2,
      gradientId: "flowGrad2",
    },
  ];
}

function buildGeometricPaths(w: number, h: number): DrawPath[] {
  const cx = w / 2;
  const cy = h / 2;
  const r = Math.min(w, h) * 0.42;
  const starPoints = 8;
  const paths: DrawPath[] = [];

  for (let i = 0; i < starPoints; i++) {
    const angle = (Math.PI * 2 * i) / starPoints - Math.PI / 2;
    const nextAngle = (Math.PI * 2 * ((i + 2) % starPoints)) / starPoints - Math.PI / 2;
    const innerR = r * 0.42;
    const x1 = cx + Math.cos(angle) * r;
    const y1 = cy + Math.sin(angle) * r;
    const x2 = cx + Math.cos(nextAngle) * innerR;
    const y2 = cy + Math.sin(nextAngle) * innerR;
    paths.push({
      d: `M ${x1} ${y1} L ${x2} ${y2}`,
      strokeWidth: 1.2,
      strokeOpacity: 0.18,
      gradientId: "geoGrad",
    });
  }

  for (let i = 0; i < 4; i++) {
    const angle = (Math.PI * 2 * i) / 4 - Math.PI / 8;
    const offsetX = Math.cos(angle) * r * 0.65;
    const offsetY = Math.sin(angle) * r * 0.65;
    paths.push({
      d: `M ${cx - offsetX} ${cy - offsetY} Q ${cx} ${cy} ${cx + offsetX} ${cy + offsetY}`,
      strokeWidth: 1.6,
      strokeOpacity: 0.2,
      gradientId: "geoGrad2",
    });
  }

  return paths;
}

function buildSparkleDots(w: number, h: number): SparkleDot[] {
  const dots: SparkleDot[] = [];
  for (let i = 0; i < 28; i++) {
    dots.push({
      cx: w * (0.05 + Math.random() * 0.9),
      cy: h * (0.05 + Math.random() * 0.9),
      r: 1 + Math.random() * 2.5,
      opacity: 0.1 + Math.random() * 0.35,
      delay: Math.random() * 3000,
    });
  }
  return dots;
}

export default React.memo(function ArtGlowCanvas({
  intensity = "moderate",
  variant = "mixed",
  opacity = 1,
}: ArtGlowCanvasProps) {
  const { colors } = useTheme();
  const { width, height } = useWindowDimensions();
  const pulseAnim = useRef(new Animated.Value(0)).current;
  const rotateAnim = useRef(new Animated.Value(0)).current;

  const intensityMultiplier = intensity === "subtle" ? 0.5 : intensity === "vivid" ? 1.4 : 1;

  useEffect(() => {
    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 4000,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(pulseAnim, {
          toValue: 0,
          duration: 4000,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ]),
    );

    const rotateLoop = Animated.loop(
      Animated.timing(rotateAnim, {
        toValue: 1,
        duration: 28000,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    );

    pulseLoop.start();
    rotateLoop.start();

    return () => {
      pulseLoop.stop();
      rotateLoop.stop();
    };
  }, [pulseAnim, rotateAnim]);

  const scale = useMemo(
    () => Math.min(width, 430),
    [width],
  );

  const containerHeight = useMemo(() => Math.max(height * 0.75, 400), [height]);

  const flowingPaths = useMemo(
    () => (variant === "flowing" || variant === "mixed" ? buildFlowingPaths(scale, containerHeight) : []),
    [scale, containerHeight, variant],
  );

  const geometricPaths = useMemo(
    () => (variant === "geometric" || variant === "mixed" ? buildGeometricPaths(scale, containerHeight) : []),
    [scale, containerHeight, variant],
  );

  const sparkleDots = useMemo(
    () => (variant === "sparkle" || variant === "mixed" ? buildSparkleDots(scale, containerHeight) : []),
    [scale, containerHeight, variant],
  );

  const glowColor = colors.accent;
  const secondaryGlow = colors.primary;
  const tertiaryGlow = colors.gold;

  const rotateInterpolation = rotateAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ["0deg", "360deg"],
  });

  const pulseOpacity = pulseAnim.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: [0.55 * intensityMultiplier, 0.9 * intensityMultiplier, 0.55 * intensityMultiplier],
  });

  return (
    <Animated.View
      style={[
        styles.container,
        { width: scale, height: containerHeight, opacity: Animated.multiply(pulseOpacity, opacity) },
      ]}
      pointerEvents="none"
    >
      <Animated.View
        style={[
          styles.svgWrapper,
          { transform: [{ rotate: rotateInterpolation }] },
        ]}
      >
        <Svg width={scale} height={containerHeight} viewBox={`0 0 ${scale} ${containerHeight}`}>
          <Defs>
            <LinearGradient id="flowGrad1" x1="0%" y1="0%" x2="100%" y2="100%">
              <Stop offset="0%" stopColor={glowColor} stopOpacity="0.7" />
              <Stop offset="50%" stopColor={secondaryGlow} stopOpacity="0.5" />
              <Stop offset="100%" stopColor={glowColor} stopOpacity="0.3" />
            </LinearGradient>
            <LinearGradient id="flowGrad2" x1="100%" y1="0%" x2="0%" y2="100%">
              <Stop offset="0%" stopColor={secondaryGlow} stopOpacity="0.6" />
              <Stop offset="50%" stopColor={tertiaryGlow} stopOpacity="0.4" />
              <Stop offset="100%" stopColor={glowColor} stopOpacity="0.3" />
            </LinearGradient>
            <LinearGradient id="geoGrad" x1="0%" y1="50%" x2="100%" y2="50%">
              <Stop offset="0%" stopColor={glowColor} stopOpacity="0.5" />
              <Stop offset="100%" stopColor={secondaryGlow} stopOpacity="0.3" />
            </LinearGradient>
            <LinearGradient id="geoGrad2" x1="0%" y1="0%" x2="100%" y2="100%">
              <Stop offset="0%" stopColor={tertiaryGlow} stopOpacity="0.45" />
              <Stop offset="100%" stopColor={glowColor} stopOpacity="0.25" />
            </LinearGradient>
            <RadialGradient id="sparkleGlow" cx="50%" cy="50%" r="50%">
              <Stop offset="0%" stopColor={glowColor} stopOpacity="0.8" />
              <Stop offset="100%" stopColor={glowColor} stopOpacity="0" />
            </RadialGradient>
          </Defs>

          {flowingPaths.map((path, index) => (
            <Path
              key={`flow-${index}`}
              d={path.d}
              stroke={`url(#${path.gradientId})`}
              strokeWidth={path.strokeWidth}
              strokeOpacity={path.strokeOpacity * intensityMultiplier}
              fill="none"
              strokeLinecap="round"
            />
          ))}

          {geometricPaths.map((path, index) => (
            <Path
              key={`geo-${index}`}
              d={path.d}
              stroke={`url(#${path.gradientId})`}
              strokeWidth={path.strokeWidth}
              strokeOpacity={path.strokeOpacity * intensityMultiplier}
              fill="none"
              strokeLinecap="round"
            />
          ))}

          {sparkleDots.map((dot, index) => (
            <Circle
              key={`sparkle-${index}`}
              cx={dot.cx}
              cy={dot.cy}
              r={dot.r}
              fill={index % 3 === 0 ? glowColor : index % 3 === 1 ? secondaryGlow : tertiaryGlow}
              opacity={dot.opacity * intensityMultiplier}
            />
          ))}
        </Svg>
      </Animated.View>

      {(variant === "mixed" || variant === "sparkle") && (
        <Animated.View
          style={[
            styles.glowOrb,
            {
              width: scale * 0.55,
              height: scale * 0.55,
              borderRadius: scale * 0.275,
              backgroundColor: glowColor,
              opacity: Animated.multiply(
                pulseAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0.03, 0.08],
                }),
                intensityMultiplier * 0.6,
              ),
              top: containerHeight * 0.15,
              left: scale * 0.22,
            },
          ]}
        />
      )}
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  container: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    overflow: "hidden",
  },
  svgWrapper: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  glowOrb: {
    position: "absolute",
  },
});
