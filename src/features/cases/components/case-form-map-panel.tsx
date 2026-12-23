"use client";

import * as React from "react";
import { MapPin, Video } from "lucide-react";
import { Map, MapMarker, MarkerContent, MapControls, useMap } from "@/components/ui/map";
import {
  createGeodeticCircleGeoJSON,
  discoverSurveillanceAssets,
  type SurveillanceAsset,
} from "@/lib/forensic-canvass-engine";

function MapClickHandler({
  onClickCoords,
}: {
  onClickCoords: (coords: { lat: number; lng: number }) => void;
}) {
  const { map, isLoaded } = useMap();
  React.useEffect(() => {
    if (!map || !isLoaded) return;
    const handleClick = (e: { lngLat: { lng: number; lat: number } }) => {
      onClickCoords({ lat: e.lngLat.lat, lng: e.lngLat.lng });
    };
    map.on("click", handleClick);
    return () => {
      map.off("click", handleClick);
    };
  }, [map, isLoaded, onClickCoords]);
  return null;
}

function MapController({ flyTarget }: { flyTarget: { lat: number; lng: number } | null }) {
  const { map, isLoaded } = useMap();
  React.useEffect(() => {
    if (!map || !isLoaded || !flyTarget) return;
    map.flyTo({
      center: [flyTarget.lng, flyTarget.lat],
      zoom: 15.5,
      essential: true,
      duration: 1200,
    });
  }, [map, isLoaded, flyTarget]);
  return null;
}

function CanvassPerimeterLayer({
  centerLat,
  centerLng,
  radiusMeters,
}: {
  centerLat: number;
  centerLng: number;
  radiusMeters: number;
}) {
  const { map, isLoaded } = useMap();

  React.useEffect(() => {
    if (!map || !isLoaded) return;

    const sourceId = "canvass-perimeter-source";
    const fillLayerId = "canvass-perimeter-fill";
    const lineLayerId = "canvass-perimeter-line";
    const circleData = createGeodeticCircleGeoJSON(centerLat, centerLng, radiusMeters);

    try {
      const source = map.getSource(sourceId) as { setData?: (data: unknown) => void } | undefined;
      if (!source) {
        map.addSource(sourceId, { type: "geojson", data: circleData });
        map.addLayer({
          id: fillLayerId,
          type: "fill",
          source: sourceId,
          paint: { "fill-color": "#665AEF", "fill-opacity": 0.16 },
        });
        map.addLayer({
          id: lineLayerId,
          type: "line",
          source: sourceId,
          paint: { "line-color": "#665AEF", "line-width": 2, "line-dasharray": [2, 2] },
        });
      } else if (typeof source.setData === "function") {
        source.setData(circleData);
      }
    } catch (e) {
      console.warn("Canvass perimeter layer error:", e);
    }
  }, [map, isLoaded, centerLat, centerLng, radiusMeters]);

  return null;
}

function CanvassCameraMarkers({
  centerLat,
  centerLng,
  radiusMeters,
  assets,
}: {
  centerLat: number;
  centerLng: number;
  radiusMeters: number;
  assets?: SurveillanceAsset[];
}) {
  const displayAssets = React.useMemo(() => {
    if (assets && assets.length > 0) return assets;
    return discoverSurveillanceAssets(centerLat, centerLng, radiusMeters);
  }, [centerLat, centerLng, radiusMeters, assets]);

  return (
    <>
      {displayAssets.map((asset) => {
        const markerBg =
          asset.source === "OSM_LIVE"
            ? "bg-emerald-500 ring-emerald-500/40"
            : asset.source === "DB_REGISTRY"
            ? "bg-blue-500 ring-blue-500/40"
            : "bg-[#665AEF] ring-[#665AEF]/40";

        return (
          <MapMarker key={asset.id} longitude={asset.lng} latitude={asset.lat}>
            <MarkerContent>
              <div className="group/cctv relative flex flex-col items-center select-none cursor-pointer">
                <div className={`size-5 rounded-full border-2 border-white shadow-md flex items-center justify-center text-white ring-2 ${markerBg}`}>
                  <Video className="size-3" />
                </div>
                <div className="absolute -top-7 px-1.5 py-0.5 rounded bg-neutral-950/95 border border-neutral-700 text-[9px] font-mono text-white opacity-0 group-hover/cctv:opacity-100 transition-opacity pointer-events-none whitespace-nowrap shadow-lg z-50 flex items-center gap-1">
                  <span className={`size-1.5 rounded-full ${asset.source === "OSM_LIVE" ? "bg-emerald-400" : asset.source === "DB_REGISTRY" ? "bg-blue-400" : "bg-[#8E85FF]"}`} />
                  <span>{asset.name} ({asset.distanceMeters}m)</span>
                </div>
              </div>
            </MarkerContent>
          </MapMarker>
        );
      })}
    </>
  );
}

export interface CaseFormMapPanelProps {
  center: { lat: number; lng: number };
  flyTarget: { lat: number; lng: number } | null;
  radiusMeters: number;
  assets?: SurveillanceAsset[];
  onChangeCoords: (coords: { lat: number; lng: number }) => void;
}

export function CaseFormMapPanel({
  center,
  flyTarget,
  radiusMeters,
  assets,
  onChangeCoords,
}: CaseFormMapPanelProps) {
  return (
    <Map
      center={[center.lng, center.lat]}
      zoom={14}
      theme="dark"
      className="size-full"
    >
      <MapControls position="top-right" showZoom showLocate />
      <MapController flyTarget={flyTarget} />
      <MapClickHandler onClickCoords={onChangeCoords} />
      <CanvassPerimeterLayer
        centerLat={center.lat}
        centerLng={center.lng}
        radiusMeters={radiusMeters}
      />
      <CanvassCameraMarkers
        centerLat={center.lat}
        centerLng={center.lng}
        radiusMeters={radiusMeters}
        assets={assets}
      />
      <MapMarker
        longitude={center.lng}
        latitude={center.lat}
        draggable
        onDragEnd={(coords) => {
          if (coords) {
            onChangeCoords({ lat: coords.lat, lng: coords.lng });
          }
        }}
      >
        <MarkerContent>
          <div className="group/pin relative flex flex-col items-center cursor-grab active:cursor-grabbing select-none">
            <div className="absolute -top-7 px-2 py-0.5 rounded-md bg-neutral-900/90 border-2 border-neutral-700 text-[10px] font-medium text-white shadow-lg pointer-events-none whitespace-nowrap opacity-90 group-hover/pin:opacity-100 transition-opacity flex items-center gap-1">
              <MapPin className="size-2.5 text-[#665AEF]" />
              <span>Drag Me</span>
            </div>
            <div className="size-8 rounded-full bg-[#665AEF] border-2 border-white shadow-2xl flex items-center justify-center text-white ring-4 ring-[#665AEF]/30">
              <MapPin className="size-4.5" />
            </div>
          </div>
        </MarkerContent>
      </MapMarker>
    </Map>
  );
}
