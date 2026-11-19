// Market-cap candles (like pump.fun) drawn with TradingView lightweight-charts v4.
import { useEffect, useRef } from 'react';
import type { IChartApi, ISeriesApi, UTCTimestamp } from 'lightweight-charts';
import { Candle, TOTAL_SUPPLY, fmtUsd, fmtNum } from '@/lib/client';

export function PriceChart({ candles, solUsd }: { candles: Candle[]; solUsd: number | null }) {
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const series = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const fitted = useRef(false);
  const usd = useRef(solUsd);
  usd.current = solUsd;

  useEffect(() => {
    let disposed = false;
    let ro: ResizeObserver | undefined;
    import('lightweight-charts').then(({ createChart, ColorType, CrosshairMode }) => {
      if (disposed || !el.current) return;
      const c = createChart(el.current, {
        height: 320,
        layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: '#b9a7d6', fontFamily: 'Rubik, sans-serif' },
        grid: { vertLines: { color: 'rgba(255,255,255,0.04)' }, horzLines: { color: 'rgba(255,255,255,0.04)' } },
        crosshair: { mode: CrosshairMode.Normal },
        rightPriceScale: { borderVisible: false },
        // Fixed candle width like pump.fun; fitContent would stretch 2 candles across the whole chart.
        timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, barSpacing: 8, minBarSpacing: 2, rightOffset: 6 },
        localization: {
          priceFormatter: (mcapSol: number) => (usd.current ? fmtUsd(mcapSol * usd.current) : `${fmtNum(mcapSol)} SOL`),
        },
      });
      series.current = c.addCandlestickSeries({
        upColor: '#19e3d1',
        downColor: '#ff4d6d',
        wickUpColor: '#19e3d1',
        wickDownColor: '#ff4d6d',
        borderVisible: false,
        priceFormat: { type: 'price', minMove: 1e-9, precision: 9 },
      });
      chart.current = c;
      ro = new ResizeObserver(() => el.current && c.applyOptions({ width: el.current.clientWidth }));
      ro.observe(el.current);
      setData();
    });
    return () => {
      disposed = true;
      ro?.disconnect();
      chart.current?.remove();
      chart.current = null;
      series.current = null;
      fitted.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function setData() {
    if (!series.current) return;
    // Chart market cap (price × supply) in SOL; the formatter converts to USD.
    series.current.setData(
      candles.map((k) => ({
        time: k.time as UTCTimestamp,
        open: k.open * TOTAL_SUPPLY,
        high: k.high * TOTAL_SUPPLY,
        low: k.low * TOTAL_SUPPLY,
        close: k.close * TOTAL_SUPPLY,
      }))
    );
    if (!fitted.current && candles.length) {
      chart.current?.timeScale().scrollToRealTime();
      fitted.current = true;
    }
  }

  useEffect(setData, [candles]);
  useEffect(() => {
    chart.current?.applyOptions({});
  }, [solUsd]);

  return (
    <div className="relative">
      <div ref={el} className="w-full" />
      {!candles.length && (
        <div className="absolute inset-0 flex items-center justify-center text-sm text-neutral-500">No trades yet</div>
      )}
    </div>
  );
}
