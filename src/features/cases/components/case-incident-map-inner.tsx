"use client";

import * as React from "react";
import type { MapMouseEvent, MapGeoJSONFeature, GeoJSONSource } from "maplibre-gl";
import type * as GeoJSON from "geojson";
import { Badge } from "@/components/ui/badge";
import {
  Map,
  MapPopup,
  MapControls,
  useMap,
  type MapRef,
} from "@/components/ui/map";

interface SelectedPoint {
  id: number;
  name: string;
  category: string;
  coordinates: [number, number];
}

function MarkersLayer({
  centerLng,
  centerLat,
  onSelectCoords,
}: {
  centerLng: number;
  centerLat: number;
  onSelectCoords?: (coords: { lat: number; lng: number } | null) => void;
}) {
  const { map, isLoaded } = useMap();
  const id = React.useId();
  const sourceId = `markers-source-${id.replace(/:/g, "")}`;
  const layerId = `markers-layer-${id.replace(/:/g, "")}`;
  const [selectedPoint, setSelectedPoint] = React.useState<SelectedPoint | null>(null);

  const pointsData = React.useMemo(() => {
    const categories = [
      "CCTV Camera",
      "Traffic Sensor",
      "Security Camera",
      "Witness Point",
      "Store Camera",
    ];
    const features = [];

    for (let i = 0; i < 20; i++) {
      const angle = (i / 20) * 2 * Math.PI + (i % 3) * 0.25;
      const distance = 0.003 + ((i * 7) % 11) * 0.0008;
      const lng = centerLng + Math.cos(angle) * distance * 1.15;
      const lat = centerLat + Math.sin(angle) * distance;

      const cat = categories[i % categories.length];
      features.push({
        type: "Feature" as const,
        properties: {
          id: i + 1,
          name: `${cat} #${101 + i}`,
          category: cat,
        },
        geometry: {
          type: "Point" as const,
          coordinates: [lng, lat],
        },
      });
    }

    return {
      type: "FeatureCollection" as const,
      features,
    };
  }, [centerLng, centerLat]);

  React.useEffect(() => {
    if (!map || !isLoaded) return;

    try {
      const existingSource = map.getSource(sourceId) as GeoJSONSource | undefined;
      if (!existingSource) {
        map.addSource(sourceId, { type: "geojson", data: pointsData });
      } else {
        existingSource.setData(pointsData);
      }

      if (!map.getLayer(layerId)) {
        map.addLayer({
          id: layerId,
          type: "circle",
          source: sourceId,
          paint: {
            "circle-radius": 6,
            "circle-color": "#3b82f6",
            "circle-stroke-width": 2,
            "circle-stroke-color": "#ffffff",
          },
        });
      }
    } catch (err) {
      console.warn("Map layer addition:", err);
    }

    const handleClick = (e: MapMouseEvent & { features?: MapGeoJSONFeature[] }) => {
      if (!e.features?.length) return;
      const feature = e.features[0];
      const coords = (feature.geometry as GeoJSON.Point).coordinates as [number, number];
      setSelectedPoint({
        id: Number(feature.properties?.id),
        name: String(feature.properties?.name || "Sensor Point"),
        category: String(feature.properties?.category || "Surveillance"),
        coordinates: coords,
      });
      onSelectCoords?.({ lat: coords[1], lng: coords[0] });
    };

    const handleMouseEnter = () => {
      map.getCanvas().style.cursor = "pointer";
    };
    const handleMouseLeave = () => {
      map.getCanvas().style.cursor = "";
    };
    const handleMapClick = (e: MapMouseEvent) => {
      const features = map.queryRenderedFeatures(e.point, { layers: [layerId] });
      if (!features.length) {
        setSelectedPoint(null);
        onSelectCoords?.(null);
      }
    };

    map.on("click", layerId, handleClick);
    map.on("click", handleMapClick);
    map.on("mouseenter", layerId, handleMouseEnter);
    map.on("mouseleave", layerId, handleMouseLeave);

    return () => {
      map.off("click", layerId, handleClick);
      map.off("click", handleMapClick);
      map.off("mouseenter", layerId, handleMouseEnter);
      map.off("mouseleave", layerId, handleMouseLeave);
      try {
        if (map.getLayer(layerId)) map.removeLayer(layerId);
        if (map.getSource(sourceId)) map.removeSource(sourceId);
      } catch {
        // ignore cleanup errors
      }
    };
  }, [map, isLoaded, sourceId, layerId, pointsData, onSelectCoords]);

  return (
    <>
      {selectedPoint && (
        <MapPopup
          longitude={selectedPoint.coordinates[0]}
          latitude={selectedPoint.coordinates[1]}
          onClose={() => {
            setSelectedPoint(null);
            onSelectCoords?.(null);
          }}
          closeOnClick={true}
          focusAfterOpen={false}
          offset={10}
          className="border-2 border-border/80 bg-popover/95 backdrop-blur-md rounded-lg shadow-2xl p-2.5 min-w-[150px] max-w-[190px] z-50 text-xs"
        >
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-1.5">
              <Badge
                variant="outline"
                className="h-4 px-1.5 py-0 text-[9px] font-semibold border-blue-500/30 text-blue-400 bg-blue-500/10 gap-1 rounded-xs uppercase tracking-wider"
              >
                <span className="size-1 rounded-full bg-blue-500" />
                {selectedPoint.category}
              </Badge>
            </div>
            <div className="flex flex-col leading-tight">
              <h4 className="text-xs font-bold text-foreground tracking-tight truncate">
                {selectedPoint.name}
              </h4>
            </div>
          </div>
        </MapPopup>
      )}
    </>
  );
}

function IncidentLocationLayer({
  lng,
  lat,
  title,
  subtitle,
  onSelectCoords,
}: {
  lng: number;
  lat: number;
  title: string;
  subtitle: string;
  onSelectCoords?: (coords: { lat: number; lng: number } | null) => void;
}) {
  const { map, isLoaded } = useMap();
  const id = React.useId().replace(/:/g, "");
  const sourceId = `incident-source-${id}`;
  const pulseLayerId = `incident-pulse-${id}`;
  const glowLayerId = `incident-glow-${id}`;
  const coreLayerId = `incident-core-${id}`;

  const [showPopup, setShowPopup] = React.useState(false);

  const incidentGeoJSON = React.useMemo(
    () => ({
      type: "FeatureCollection" as const,
      features: [
        {
          type: "Feature" as const,
          properties: { title, subtitle },
          geometry: { type: "Point" as const, coordinates: [lng, lat] },
        },
      ],
    }),
    [lng, lat, title, subtitle]
  );

  React.useEffect(() => {
    if (!map || !isLoaded) return;

    let animId: number | null = null;

    try {
      const existingSource = map.getSource(sourceId) as GeoJSONSource | undefined;
      if (!existingSource) {
        map.addSource(sourceId, { type: "geojson", data: incidentGeoJSON });
      } else {
        existingSource.setData(incidentGeoJSON);
      }

      if (!map.getLayer(pulseLayerId)) {
        map.addLayer({
          id: pulseLayerId,
          type: "circle",
          source: sourceId,
          paint: {
            "circle-radius": 8,
            "circle-color": "#ef4444",
            "circle-opacity": 0.45,
            "circle-stroke-width": 1.5,
            "circle-stroke-color": "#f87171",
            "circle-stroke-opacity": 0.7,
            "circle-pitch-alignment": "map",
          },
        });
      }

      if (!map.getLayer(glowLayerId)) {
        map.addLayer({
          id: glowLayerId,
          type: "circle",
          source: sourceId,
          paint: {
            "circle-radius": 14,
            "circle-color": "#ef4444",
            "circle-opacity": 0.3,
            "circle-blur": 0.4,
            "circle-pitch-alignment": "map",
          },
        });
      }

      if (!map.getLayer(coreLayerId)) {
        map.addLayer({
          id: coreLayerId,
          type: "circle",
          source: sourceId,
          paint: {
            "circle-radius": 8,
            "circle-color": "#ef4444",
            "circle-stroke-width": 2.5,
            "circle-stroke-color": "#ffffff",
            "circle-pitch-alignment": "map",
          },
        });
      }

      const start = performance.now();
      const runAnimation = () => {
        if (document.visibilityState === "visible") {
          const elapsed = performance.now() - start;
          const progress = (elapsed % 1800) / 1800;
          const currentRadius = 8 + progress * 22;
          const currentOpacity = 0.6 * (1 - progress);
          const strokeOpacity = 0.8 * (1 - progress);

          if (map.getLayer(pulseLayerId)) {
            map.setPaintProperty(pulseLayerId, "circle-radius", currentRadius);
            map.setPaintProperty(pulseLayerId, "circle-opacity", currentOpacity);
            map.setPaintProperty(pulseLayerId, "circle-stroke-opacity", strokeOpacity);
          }
        }
        animId = requestAnimationFrame(runAnimation);
      };
      animId = requestAnimationFrame(runAnimation);
    } catch (err) {
      console.warn("Incident layer initialization error:", err);
    }

    const handleClick = () => {
      setShowPopup(true);
      onSelectCoords?.({ lat, lng });
    };
    const handleMouseEnter = () => {
      map.getCanvas().style.cursor = "pointer";
    };
    const handleMouseLeave = () => {
      map.getCanvas().style.cursor = "";
    };
    const handleMapClick = (e: MapMouseEvent) => {
      const features = map.queryRenderedFeatures(e.point, { layers: [coreLayerId] });
      if (!features.length) {
        setShowPopup(false);
        onSelectCoords?.(null);
      }
    };

    map.on("click", coreLayerId, handleClick);
    map.on("click", handleMapClick);
    map.on("mouseenter", coreLayerId, handleMouseEnter);
    map.on("mouseleave", coreLayerId, handleMouseLeave);

    return () => {
      if (animId) cancelAnimationFrame(animId);
      map.off("click", coreLayerId, handleClick);
      map.off("click", handleMapClick);
      map.off("mouseenter", coreLayerId, handleMouseEnter);
      map.off("mouseleave", coreLayerId, handleMouseLeave);
      try {
        if (map.getLayer(coreLayerId)) map.removeLayer(coreLayerId);
        if (map.getLayer(glowLayerId)) map.removeLayer(glowLayerId);
        if (map.getLayer(pulseLayerId)) map.removeLayer(pulseLayerId);
        if (map.getSource(sourceId)) map.removeSource(sourceId);
      } catch {
        // ignore cleanup
      }
    };
  }, [map, isLoaded, sourceId, pulseLayerId, glowLayerId, coreLayerId, incidentGeoJSON, lat, lng, onSelectCoords]);

  return (
    <>
      {showPopup && (
        <MapPopup
          longitude={lng}
          latitude={lat}
          onClose={() => {
            setShowPopup(false);
            onSelectCoords?.(null);
          }}
          closeOnClick={true}
          focusAfterOpen={false}
          offset={12}
          className="border-2 border-border/80 bg-popover/95 backdrop-blur-md rounded-lg shadow-2xl p-2.5 min-w-[150px] max-w-[190px] z-50 text-xs"
        >
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-1.5">
              <Badge
                variant="outline"
                className="h-4 px-1.5 py-0 text-[9px] font-semibold border-rose-500/30 text-rose-400 bg-rose-500/10 gap-1 rounded-xs uppercase tracking-wider"
              >
                <span className="size-1 rounded-full bg-rose-500 animate-pulse" />
                Incident Site
              </Badge>
            </div>
            <div className="flex flex-col leading-tight">
              <h4 className="text-xs font-bold text-foreground tracking-tight truncate">{title}</h4>
              <p className="text-[10px] text-muted-foreground mt-0.5 truncate">{subtitle}</p>
            </div>
          </div>
        </MapPopup>
      )}
    </>
  );
}

export interface CaseIncidentMapInnerProps {
  lng: number;
  lat: number;
  title: string;
  subtitle: string;
  caseKey: string;
  onSelectCoords: (coords: { lat: number; lng: number } | null) => void;
}

export function CaseIncidentMapInner({
  lng,
  lat,
  title,
  subtitle,
  caseKey,
  onSelectCoords,
}: CaseIncidentMapInnerProps) {
  const mapRef = React.useRef<MapRef>(null);

  React.useEffect(() => {
    const onFullscreenChange = () => {
      setTimeout(() => {
        mapRef.current?.resize();
      }, 50);
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  React.useEffect(() => {
    if (mapRef.current) {
      try {
        mapRef.current.flyTo({
          center: [lng, lat],
          zoom: 14,
          essential: true,
        });
      } catch {
        // Map initializing
      }
    }
  }, [lng, lat, caseKey]);

  return (
    <Map
      ref={mapRef}
      theme="dark"
      attributionControl={false}
      center={[lng, lat]}
      zoom={14}
      className="w-full h-full [&_.maplibregl-ctrl-attrib]:hidden! [&_.maplibregl-ctrl-attrib-button]:hidden!"
    >
      <MapControls
        position="top-right"
        showZoom={false}
        showFullscreen={true}
        className="top-2.5 right-2.5 [&>div]:bg-background/85! [&>div]:backdrop-blur-md! [&>div]:border-2! [&>div]:border-border/80! [&_button]:text-muted-foreground! [&_button:hover]:text-foreground! [&_button:hover]:bg-accent/50! shadow-xs"
      />
      <MarkersLayer centerLng={lng} centerLat={lat} onSelectCoords={onSelectCoords} />
      <IncidentLocationLayer
        lng={lng}
        lat={lat}
        title={title}
        subtitle={subtitle}
        onSelectCoords={onSelectCoords}
      />
    </Map>
  );
}
