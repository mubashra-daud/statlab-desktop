"use client";

import React, { useEffect, useRef } from "react";
import * as echarts from "echarts";
import { Download, RotateCcw } from "lucide-react";

interface EChartPanelProps {
  title: string;
  subtitle?: string;
  option: echarts.EChartsOption;
  height?: number;
  badge?: string;
}

export function EChartPanel({
  title,
  subtitle,
  option,
  height = 360,
  badge,
}: EChartPanelProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;
    const chart = echarts.init(containerRef.current, undefined, {
      renderer: "canvas",
    });
    chartRef.current = chart;

    const ro = new ResizeObserver(() => {
      chart.resize();
    });
    ro.observe(containerRef.current);

    return () => {
      ro.disconnect();
      chart.dispose();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!chartRef.current) return;
    chartRef.current.setOption(
      {
        backgroundColor: "transparent",
        textStyle: {
          color: "#CBD5E1",
          fontFamily: 'Inter, "Segoe UI", system-ui, sans-serif',
        },
        ...option,
      },
      true
    );
  }, [option]);

  const handleExportPng = () => {
    if (!chartRef.current) return;
    const url = chartRef.current.getDataURL({
      type: "png",
      pixelRatio: 2,
      backgroundColor: "#0B111D",
    });
    const a = document.createElement("a");
    a.href = url;
    a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, "_")}.png`;
    a.click();
  };

  const handleResetZoom = () => {
    if (!chartRef.current) return;
    chartRef.current.dispatchAction({
      type: "dataZoom",
      start: 0,
      end: 100,
    });
  };

  return (
    <div className="panel flex flex-col overflow-hidden">
      <div className="panel-header">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="text-xs font-semibold text-slate-100 truncate">{title}</h3>
            {badge && (
              <span className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">
                {badge}
              </span>
            )}
          </div>
          {subtitle && (
            <p className="text-[11px] text-slate-400 truncate mt-0.5">{subtitle}</p>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleResetZoom}
            title="Reset zoom"
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-obsidian-800 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleExportPng}
            title="Export high-DPI PNG"
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-obsidian-800 transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
      <div className="p-2">
        <div ref={containerRef} style={{ width: "100%", height }} />
      </div>
    </div>
  );
}
