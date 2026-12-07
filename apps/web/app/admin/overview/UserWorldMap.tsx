"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { geoGraticule10, geoMercator, geoPath } from "d3-geo";
import { select } from "d3-selection";
import { zoom, zoomIdentity, type ZoomBehavior, type ZoomTransform } from "d3-zoom";
import Supercluster from "supercluster";
import { ChevronDown, Globe2, LocateFixed, MapPin, Maximize2, Minus, Plus, X } from "lucide-react";
import { fetchStaticJson } from "../../../lib/network/staticJson";
import { aggregateGeography, createGeographyIndex, type CityReference, type GeographyInput, type GeographicGroup, type WorldData } from "./geography";
import { KURDISTAN_LABEL_POSITION, KURDISTAN_REGION } from "./kurdistanRegion";
import styles from "./Overview.module.css";

type Props = { geography: GeographyInput; updatedAt: string | null; loading: boolean; unavailable: boolean };
type PointProps = GeographicGroup & { cluster?: false };
type ClusterProps = { users: number };
type Reference = { world: WorldData; index: ReturnType<typeof createGeographyIndex> };
let referencePromise: Promise<Reference> | null = null;

function loadReference() {
  if (!referencePromise) {
    referencePromise = Promise.all([
      fetchStaticJson<WorldData>("/admin-geography/world.json"),
      fetchStaticJson<CityReference[]>("/admin-geography/cities.json"),
    ]).then(([world, cities]) => ({ world, index: createGeographyIndex(world, cities) }))
      .catch(error => { referencePromise = null; throw error; });
  }
  return referencePromise;
}

export default function UserWorldMap({ geography, updatedAt, loading, unavailable }: Props) {
  const [reference, setReference] = useState<Reference | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [showKurdistan, setShowKurdistan] = useState(true);
  const regionDescriptionId = useId();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [dimensions, setDimensions] = useState({ width: 900, height: 380 });
  const [transform, setTransform] = useState(zoomIdentity);
  const [changed, setChanged] = useState<Set<string>>(new Set());
  const svgRef = useRef<SVGSVGElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const expandRef = useRef<HTMLButtonElement>(null);
  const behaviorRef = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const transformRef = useRef<ZoomTransform>(zoomIdentity);
  const previousCounts = useRef<Map<string, number> | null>(null);

  useEffect(() => {
    let cancelled = false;
    setError("");
    loadReference().then(value => { if (!cancelled) setReference(value); }).catch(() => { if (!cancelled) setError("Map reference unavailable. Your admin data is unchanged."); });
    return () => { cancelled = true; };
  }, [retry]);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const observer = new ResizeObserver(entries => {
      const { width, height } = entries[0].contentRect;
      if (width > 0 && height > 0) setDimensions({ width, height });
    });
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!svgRef.current) return;
    const behavior = zoom<SVGSVGElement, unknown>().extent([[0, 0], [dimensions.width, dimensions.height]])
      .scaleExtent([1, 128]).translateExtent([[-dimensions.width, -dimensions.height], [dimensions.width * 2, dimensions.height * 2]])
      .filter(event => !event.button && !(event.target as Element).closest('[role="button"]'))
      .on("zoom", event => { transformRef.current = event.transform; setTransform(event.transform); });
    behaviorRef.current = behavior;
    const element = select(svgRef.current);
    element.call(behavior).call(behavior.transform, transformRef.current);
    return () => { element.on(".zoom", null); };
  }, [dimensions]);

  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (event.key === "Escape") {
        if (selectedId) {
          (svgRef.current?.querySelector<SVGGElement>('[aria-pressed="true"]') ?? expandRef.current)?.focus();
          setSelectedId(null);
        }
        else setExpanded(false);
      }
      if (!expanded || event.key !== "Tab") return;
      const nodes = Array.from(sectionRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), a[href], summary, [tabindex="0"]') ?? []).filter(node => node.getClientRects().length > 0);
      const first = nodes[0]; const last = nodes.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [expanded, selectedId]);

  useEffect(() => {
    if (!expanded) return;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    expandRef.current?.focus();
    // Inert only siblings along the expanded tool's ancestor chain, never the tool itself.
    const siblings: HTMLElement[] = [];
    let current: HTMLElement | null = sectionRef.current;
    while (current && current !== document.body) {
      if (current.parentElement) for (const sibling of Array.from(current.parentElement.children)) {
        if (sibling !== current && sibling instanceof HTMLElement && !sibling.inert) { sibling.inert = true; siblings.push(sibling); }
      }
      current = current.parentElement;
    }
    return () => { document.body.style.overflow = overflow; siblings.forEach(node => { node.inert = false; }); expandRef.current?.focus(); };
  }, [expanded]);

  const summary = useMemo(() => reference ? aggregateGeography(geography, reference.index, updatedAt) : null, [geography, reference, updatedAt]);
  useEffect(() => {
    if (!summary) return;
    const next = new Map(summary.groups.map(group => [group.id, group.count]));
    if (previousCounts.current) setChanged(new Set([...next].filter(([id, count]) => previousCounts.current?.get(id) !== count).map(([id]) => id)));
    previousCounts.current = next;
    const timer = window.setTimeout(() => setChanged(new Set()), 700);
    return () => clearTimeout(timer);
  }, [summary]);

  const projection = useMemo(() => {
    const mapProjection = geoMercator();
    if (reference) mapProjection.fitExtent([[16, 20], [dimensions.width - 16, dimensions.height - 20]], { ...reference.world, features: reference.world.features.filter(item => item.properties.code !== "AQ") });
    else mapProjection.scale(dimensions.width / (2 * Math.PI)).translate([dimensions.width / 2, dimensions.height / 2]);
    return mapProjection;
  }, [dimensions, reference]);
  const path = useMemo(() => geoPath(projection), [projection]);
  const countries = useMemo(() => reference?.world.features.filter(item => item.properties.code !== "AQ").map(item => ({ properties: item.properties, path: path(item) ?? "" })) ?? [], [reference, path]);
  const graticule = useMemo(() => path(geoGraticule10()) ?? "", [path]);
  const regionPath = useMemo(() => path(KURDISTAN_REGION) ?? "", [path]);
  const regionBounds = useMemo(() => path.bounds(KURDISTAN_REGION), [path]);
  const regionLabelPoint = projection(KURDISTAN_LABEL_POSITION);
  const regionLabel = regionLabelPoint ? transform.apply(regionLabelPoint) : null;
  const regionLabelVisible = showKurdistan && reference && regionLabel
    && (regionBounds[1][0] - regionBounds[0][0]) * transform.k > 160
    && regionLabel[0] > 60 && regionLabel[0] < dimensions.width - 60
    && regionLabel[1] > 24 && regionLabel[1] < dimensions.height - 24;
  const clusterIndex = useMemo(() => {
    const index = new Supercluster<PointProps, ClusterProps>({ radius: 44, maxZoom: 10, map: point => ({ users: point.count }), reduce: (result, next) => { result.users += next.users; } });
    index.load((summary?.groups ?? []).map(group => ({ type: "Feature", geometry: { type: "Point", coordinates: group.coordinates }, properties: group })));
    return index;
  }, [summary]);
  const worldWidth = projection.scale() * Math.PI * 2;
  const level = Math.max(0, Math.floor(Math.log2(transform.k * worldWidth / 512)));
  const markers = useMemo(() => clusterIndex.getClusters([-180, -85, 180, 85], level), [clusterIndex, level]);
  const selected = summary?.groups.find(group => group.id === selectedId);
  const hovered = summary?.groups.find(group => group.id === hoverId);
  const countryCodes = useMemo(() => new Set(summary?.groups.map(group => group.code)), [summary]);
  const number = (value: number) => new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(value);

  function closeDetails() {
    (svgRef.current?.querySelector<SVGGElement>('[aria-pressed="true"]') ?? expandRef.current)?.focus();
    setSelectedId(null);
  }
  function zoomBy(scale: number) { if (svgRef.current && behaviorRef.current) select(svgRef.current).call(behaviorRef.current.scaleBy, scale); }
  function worldView() { if (svgRef.current && behaviorRef.current) select(svgRef.current).call(behaviorRef.current.transform, zoomIdentity); }
  function focusPoint(coordinates: number[], scale: number) {
    const point = projection([coordinates[0], coordinates[1]]);
    if (point && svgRef.current && behaviorRef.current) select(svgRef.current).call(behaviorRef.current.transform, zoomIdentity.translate(dimensions.width / 2, dimensions.height / 2).scale(Math.min(128, scale)).translate(-point[0], -point[1]));
  }
  function focusKurdistan() {
    if (!reference || !svgRef.current || !behaviorRef.current) return;
    const [[left, top], [right, bottom]] = regionBounds;
    const padding = 42;
    const scale = Math.max(1, Math.min(128, (dimensions.width - padding * 2) / (right - left), (dimensions.height - padding * 2) / (bottom - top)));
    setShowKurdistan(true);
    setSelectedId(null);
    setHoverId(null);
    select(svgRef.current).call(behaviorRef.current.transform, zoomIdentity.translate(dimensions.width / 2, dimensions.height / 2).scale(scale).translate(-(left + right) / 2, -(top + bottom) / 2));
  }

  return (
    <section ref={sectionRef} className={`${styles.mapSection} ${expanded ? styles.mapExpanded : ""}`} aria-label="Geographic user distribution" role={expanded ? "dialog" : undefined} aria-modal={expanded || undefined}>
      <div className={styles.sectionHead}>
        <div><h2><Globe2 size={18} /> Community around the world</h2><p>{summary ? `${summary.located} mapped profiles / ${geography.sampledProfiles} loaded profiles` : "Geographic distribution"}</p></div>
        <button ref={expandRef} className={styles.iconButton} onClick={() => setExpanded(!expanded)} aria-label={expanded ? "Close expanded map" : "Expand map"} title={expanded ? "Close expanded map" : "Expand map"}>{expanded ? <X size={18} /> : <Maximize2 size={17} />}</button>
      </div>
      <div className={styles.mapLayerBar} role="group" aria-label="Map layers">
        <label className={styles.regionToggle}>
          <input type="checkbox" checked={showKurdistan} onChange={event => setShowKurdistan(event.target.checked)} aria-describedby={regionDescriptionId} />
          <span className={styles.regionSwatch} aria-hidden="true" />
          <span>Kurdistan</span>
        </label>
        <span id={regionDescriptionId} className={styles.regionDescription}>Approximate cultural region.<br />Not an international border.</span>
        <button className={styles.iconButton} onClick={focusKurdistan} disabled={!reference} aria-label="Focus Kurdistan region" title="Focus Kurdistan region"><LocateFixed size={18} /></button>
      </div>
      <div className={styles.mapFrame} ref={frameRef}>
        <svg ref={svgRef} className={styles.worldSvg} width={dimensions.width} height={dimensions.height} viewBox={`0 0 ${dimensions.width} ${dimensions.height}`} role="group" tabIndex={0} aria-label="Interactive world map" onKeyDown={event => {
          if (event.target !== event.currentTarget || !behaviorRef.current) return;
          const movement: Record<string, [number, number]> = { ArrowLeft: [50, 0], ArrowRight: [-50, 0], ArrowUp: [0, 50], ArrowDown: [0, -50] };
          if (movement[event.key]) { event.preventDefault(); const [x, y] = movement[event.key]; select(event.currentTarget).call(behaviorRef.current.translateBy, x / transform.k, y / transform.k); }
          if (event.key === "Home") { event.preventDefault(); worldView(); }
        }} onClick={event => { if (!(event.target as Element).closest('[role="button"]')) setSelectedId(null); }}>
          <g transform={transform.toString()}>
            <path d={graticule} className={styles.graticule} vectorEffect="non-scaling-stroke" />
            {countries.map((country, position) => <path key={`${country.properties.code}-${position}`} d={country.path} className={styles.country} data-populated={countryCodes.has(country.properties.code)} data-selected={selected?.code === country.properties.code} vectorEffect="non-scaling-stroke" />)}
            {showKurdistan && reference && <g className={styles.regionLayer} data-region="kurdistan" role="img" aria-label="Kurdistan, approximate cultural region, not an international border">
              <path d={regionPath} className={styles.regionHalo} vectorEffect="non-scaling-stroke" />
              <path d={regionPath} className={styles.regionOutline} vectorEffect="non-scaling-stroke" />
            </g>}
          </g>
          {regionLabelVisible && regionLabel && <text x={regionLabel[0]} y={regionLabel[1]} className={styles.regionLabel} textAnchor="middle" aria-hidden="true">Kurdistan</text>}
          {markers.map(marker => {
            const point = projection(marker.geometry.coordinates as [number, number]);
            if (!point) return null;
            const [x, y] = transform.apply(point);
            if (x < -40 || y < -40 || x > dimensions.width + 40 || y > dimensions.height + 40) return null;
            const cluster = !!marker.properties.cluster;
            const props = marker.properties;
            const group = props as PointProps;
            const clusterProps = props as Supercluster.ClusterProperties & ClusterProps;
            const count = cluster ? (props as Supercluster.ClusterProperties & ClusterProps).users : group.count;
            const radius = Math.min(24, 13 + Math.log2(count + 1) * 2);
            const label = cluster ? `${count} users in ${clusterProps.point_count} locations. Zoom in` : `${group.name}, ${group.country}. ${count} users. ${group.precision} level`;
            const activate = () => {
              setHoverId(null);
              if (cluster) focusPoint(marker.geometry.coordinates, 2 ** clusterIndex.getClusterExpansionZoom(clusterProps.cluster_id) * 512 / worldWidth * 1.05);
              else setSelectedId(group.id);
            };
            return <g key={cluster ? `cluster-${clusterProps.cluster_id}` : group.id} transform={`translate(${x},${y})`} role="button" tabIndex={0} aria-label={label} aria-pressed={!cluster && selectedId === group.id} className={styles.marker} data-cluster={cluster} data-precision={cluster ? "cluster" : group.precision} data-changed={!cluster && changed.has(group.id)} onClick={event => { event.stopPropagation(); activate(); }} onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); activate(); } }} onMouseEnter={() => { if (!cluster) setHoverId(group.id); }} onMouseLeave={() => setHoverId(null)}>
              <title>{label}</title><circle r={Math.max(22, radius + 4)} className={styles.markerHit} /><circle r={radius + 4} className={styles.markerHalo} /><circle r={radius} className={styles.markerCore} /><text textAnchor="middle" dominantBaseline="central">{number(count)}</text>
            </g>;
          })}
        </svg>
        <div className={styles.mapControls}>
          <button className={styles.iconButton} onClick={() => zoomBy(1.7)} disabled={transform.k >= 128} aria-label="Zoom in" title="Zoom in"><Plus size={18} /></button>
          <button className={styles.iconButton} onClick={() => zoomBy(1 / 1.7)} disabled={transform.k <= 1} aria-label="Zoom out" title="Zoom out"><Minus size={18} /></button>
          <button className={styles.iconButton} onClick={worldView} aria-label="Reset to world view" title="World view"><Globe2 size={18} /></button>
        </div>
        {(!reference || unavailable || !summary?.located) && <div className={styles.mapNotice} role="status"><Globe2 size={28} /><strong>{error || (unavailable ? "Geographic user data is unavailable" : !reference || loading ? "Loading geographic data" : "No geographic user data to display")}</strong>{error && <button className={styles.textButton} onClick={() => setRetry(value => value + 1)}>Retry map</button>}</div>}
        {hovered && !selected && <div className={styles.mapHover} role="tooltip"><strong>{hovered.name}</strong><span>{hovered.country} / {hovered.count} users</span></div>}
        {selected && <div className={styles.mapDetail} aria-label="Selected location details" aria-live="polite">
          <button className={styles.iconButton} onClick={closeDetails} aria-label="Close location details" title="Close details"><X size={16} /></button>
          <small>{selected.precision === "city" ? "CITY-LEVEL AGGREGATE" : "COUNTRY-LEVEL AGGREGATE"}</small><h3>{selected.name}</h3><p>{selected.precision === "city" ? selected.country : "City unavailable or not uniquely resolved"}</p>
          <div className={styles.detailMetrics}><span><strong>{selected.count}</strong>users</span><span><strong>{geography.sampledProfiles ? (selected.count / geography.sampledProfiles * 100).toFixed(1) : "0"}%</strong>of loaded profiles</span><span><strong>{selected.recent}</strong>new in 7 days</span></div>
        </div>}
        <div className={styles.mapAttribution}><a href="https://www.naturalearthdata.com/about/terms-of-use/" target="_blank" rel="noreferrer">Natural Earth</a> / <a href="https://www.geonames.org/" target="_blank" rel="noreferrer">GeoNames</a></div>
      </div>
      <div className={styles.mapFooter}><span><MapPin size={13} /> City / country aggregates</span><span>{summary ? `${summary.missing} without location / ${summary.unresolved} unresolved` : "No private positions"}</span><span>{geography.totalProfiles !== null && geography.totalProfiles > geography.sampledProfiles ? `Sample of ${geography.sampledProfiles} / ${geography.totalProfiles} profiles` : `Up to ${geography.limit} loaded profiles`}</span></div>
      {!!summary?.groups.length && <details className={styles.locationList}><summary>Locations <span>{summary.groups.length}</span><ChevronDown size={15} /></summary><div>{summary.groups.map(group => <button key={group.id} onClick={() => { setSelectedId(group.id); focusPoint(group.coordinates, group.precision === "city" ? 8 : 3); }}><span>{group.name}<small>{group.country} / {group.precision} level</small></span><strong>{group.count}</strong></button>)}</div></details>}
    </section>
  );
}
