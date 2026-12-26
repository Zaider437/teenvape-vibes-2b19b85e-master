import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { getEventSettings } from "@/lib/admin.functions";
import { FallingEffects } from "./FallingEffects";
import { EventGarland, EventCountdown, EventPromo } from "./EventDecor";

type EventThemeValue = {
  eventThemeActive: boolean;
  eventTimerVisible: boolean;
  eventStart: number;
  snowActive: boolean;
};

const EventThemeContext = createContext<EventThemeValue | null>(null);

export function useEventTheme(): EventThemeValue {
  return (
    useContext(EventThemeContext) ?? {
      eventThemeActive: false,
      eventTimerVisible: false,
      eventStart: 0,
      snowActive: false,
    }
  );
}

export function EventThemeProvider({ children }: { children: ReactNode }) {
  const getEvt = useServerFn(getEventSettings);
  const location = useLocation();
  const [eventSettings, setEventSettings] = useState<any>(null);
  const [snowActive, setSnowActive] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const getEvtRef = useRef(getEvt);

  useEffect(() => {
    getEvtRef.current = getEvt;
  }, [getEvt]);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      getEvtRef.current()
        .then((s) => {
          if (!cancelled) setEventSettings(s);
        })
        .catch(() => {
          if (!cancelled) setEventSettings(null);
        });
    load();
    return () => {
      cancelled = true;
    };
  }, [location.pathname]);

  const pathname = location.pathname;
  const isStorefront =
    pathname === "/" || pathname === "/event" || pathname.startsWith("/b/") || pathname === "/order-cancel";
  const isShopRoute = pathname === "/" || pathname === "/event";
  const isPreview = pathname === "/event" || pathname.startsWith("/event/");

  const eventEnabled = !!eventSettings?.enabled || isPreview;
  const eventStart = eventSettings ? new Date(eventSettings.start_at).getTime() : 0;
  const eventEnd = eventSettings ? new Date(eventSettings.end_at).getTime() : 0;
  const eventThemeActive =
    isPreview ||
    (eventEnabled && eventStart > 0 && now >= eventStart && (eventEnd === 0 || now <= eventEnd));
  const eventTimerVisible =
    eventEnabled && !isPreview && eventStart > 0 && now < eventStart;

  return (
    <EventThemeContext.Provider value={{ eventThemeActive, eventTimerVisible, eventStart, snowActive }}>
      {isStorefront && <FallingEffects onSnowChange={setSnowActive} forceSnow={isPreview} />}
      {isStorefront && eventThemeActive && (
        <div className="fixed inset-0 pointer-events-none z-[45] overflow-hidden">
          <div className="absolute inset-0 event-ambient event-ambient-winter" />
          <EventGarland top={0} />
          <div className="absolute top-14 left-3 text-3xl sm:text-4xl snowman-float">⛄</div>
          <div className="hidden sm:block absolute top-16 right-4 text-3xl sm:text-4xl snowman-float snowman-tilt">
            ⛄
          </div>
          <div
            className="absolute bottom-24 left-0 text-xl sm:text-2xl snowman-drift"
            style={{ animationDelay: "0s" }}
          >
            ⛄
          </div>
          <div className="hidden sm:block absolute bottom-10 left-0 text-2xl sm:text-3xl snowman-drift snowman-drift-reverse" style={{ animationDelay: "5s" }}>
            ⛄
          </div>
          <div className="absolute bottom-1/3 left-0 text-lg sm:text-xl snowman-drift snowman-drift-reverse" style={{ animationDelay: "2s" }}>
            ⛄
          </div>
          <div className="absolute top-1/4 right-0 text-xl sm:text-2xl gift-drift">🎁</div>
          <div className="hidden sm:block absolute top-1/2 right-0 text-lg sm:text-xl gift-drift gift-drift-reverse" style={{ animationDelay: "3s" }}>
            🎁
          </div>
          <div className="hidden sm:block absolute top-32 left-1/3 text-xl snowflake-spin">❄️</div>
          <div className="hidden sm:block absolute top-40 right-1/4 text-lg snowflake-spin" style={{ animationDelay: "1.5s" }}>
            ❄️
          </div>
          <div className="absolute top-24 left-10 text-lg snowflake-spin" style={{ animationDelay: "3s" }}>
            ❄️
          </div>
          <div className="absolute top-1/3 right-10 text-xl snowflake-spin">❄️</div>
        </div>
      )}
      {isStorefront && !isShopRoute && eventTimerVisible && <EventCountdown target={eventStart} />}
      {isStorefront && !isShopRoute && eventThemeActive && <EventPromo />}
      {children}
    </EventThemeContext.Provider>
  );
}