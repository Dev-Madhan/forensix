"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { MapPin, ArrowUpRight } from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { ResolvedCaseDetail } from "@/features/cases/resolve-case";
import { resolveCaseLocation } from "@/lib/case-location-resolver";

// Lazy-load MapLibre GL (~1.42 MB) so case overview & metadata hydrate immediately
const CaseIncidentMapInner = dynamic(
  () =>
    import("@/features/cases/components/case-incident-map-inner").then(
      (mod) => mod.CaseIncidentMapInner
    ),
  {
    ssr: false,
    loading: () => (
      <div className="w-full h-full bg-[#0A0E17] flex items-center justify-center">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className="size-2 rounded-full bg-[#0070F3] animate-pulse" />
          <span>Loading map data...</span>
        </div>
      </div>
    ),
  }
);

interface CaseIncidentLocationCardProps {
  caseData: ResolvedCaseDetail;
  className?: string;
}

export function CaseIncidentLocationCard({
  caseData,
  className,
}: CaseIncidentLocationCardProps) {
  const resolvedLoc = React.useMemo(() => resolveCaseLocation(caseData), [caseData]);

  const exactLocationTitle = resolvedLoc.title;
  const locationSubtitle = resolvedLoc.subtitle;
  const [lng, lat] = resolvedLoc.coordinates;

  const caseKey = `${caseData.id}-${caseData.caseNumber}`;
  const [selectedState, setSelectedState] = React.useState<{
    caseKey: string;
    coords: { lat: number; lng: number } | null;
  }>({ caseKey, coords: null });

  const handleSelectCoords = React.useCallback(
    (coords: { lat: number; lng: number } | null) => {
      setSelectedState({ caseKey, coords });
    },
    [caseKey]
  );

  const selectedCoords = selectedState.caseKey === caseKey ? selectedState.coords : null;

  const displayLat = selectedCoords ? selectedCoords.lat : lat;
  const displayLng = selectedCoords ? selectedCoords.lng : lng;

  return (
    <Card
      className={`border-2 border-border/80 bg-card/40 backdrop-blur-xs rounded-xl shadow-xs ${
        className || ""
      }`}
    >
      <CardHeader className="flex flex-row items-center justify-between pb-3.5 border-b-2 border-border/60">
        <div className="flex items-center gap-2.5">
          <MapPin className="size-4.5 text-[#0070F3] shrink-0" />
          <CardTitle className="text-sm sm:text-base font-bold font-heading text-foreground">
            Incident Location
          </CardTitle>
        </div>
        <a
          href={resolvedLoc.googleMapsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-xs font-medium text-[#0070F3] hover:text-[#0070F3]/80 transition-colors cursor-pointer group"
        >
          <span>View on Map</span>
          <ArrowUpRight className="size-3 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
        </a>
      </CardHeader>

      <CardContent className="pt-4 pb-4 px-4 sm:px-5">
        <div className="relative aspect-[16/9] w-full rounded-lg overflow-hidden border-2 border-border/80 bg-[#090D14] shadow-inner">
          <CaseIncidentMapInner
            lng={lng}
            lat={lat}
            title={exactLocationTitle}
            subtitle={locationSubtitle}
            caseKey={caseKey}
            onSelectCoords={handleSelectCoords}
          />

          {/* Coordinates Overlay Tag (Top-Left) */}
          <div className="absolute top-2.5 left-2.5 z-10 pointer-events-none">
            <Badge
              variant="outline"
              className="h-6 rounded-md border-2 border-border/80 bg-background/85 px-2 text-[10px] font-heading font-medium tracking-wide text-muted-foreground backdrop-blur-md shadow-xs transition-colors duration-200"
            >
              {displayLat.toFixed(4)}° N, {displayLng.toFixed(4)}° E
            </Badge>
          </div>

          {/* Location Badge Overlay (Bottom-Left) */}
          <div className="absolute bottom-2.5 left-2.5 z-10 pointer-events-none">
            <Badge
              variant="outline"
              className="h-7 items-center gap-2 rounded-md border-2 border-border/80 bg-background/85 px-2.5 text-xs font-heading font-medium backdrop-blur-md shadow-xs"
            >
              <span className="font-semibold text-foreground tracking-tight">
                {exactLocationTitle}
              </span>
              <span className="text-muted-foreground/40 text-[11px] select-none">|</span>
              <span className="text-[11px] text-muted-foreground font-normal">
                {locationSubtitle}
              </span>
            </Badge>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
