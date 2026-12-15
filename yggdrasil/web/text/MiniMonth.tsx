import { ChevronLeft, ChevronRight } from "lucide-react";
import { addMonths, isoWeek, monthOf, monthWeeks } from "./dates.ts";

interface MiniMonthProps {
  /** YYYY-MM shown */
  month: string;
  onMonth: (month: string) => void;
  today: string;
  selected?: string | null;
  onPick: (date: string) => void;
}

const HEAD = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const arrow = "rounded p-1 text-gray-500 hover:bg-gray-100 hover:text-gray-800";

/**
 * A small month, Monday first, with ISO week numbers, for picking a date. Not the browser's date
 * picker, which follows the browser's language.
 */
export function MiniMonth({ month, onMonth, today, selected, onPick }: MiniMonthProps) {
  return (
    <div className="w-full text-xs select-none">
      <div className="mb-1 flex items-center justify-between">
        <button
          type="button"
          className={arrow}
          aria-label="Previous month"
          onClick={() => onMonth(addMonths(month, -1))}
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <span className="font-semibold text-gray-700 tabular-nums">{month}</span>
        <button type="button" className={arrow} aria-label="Next month" onClick={() => onMonth(addMonths(month, 1))}>
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
      <table className="w-full table-fixed border-collapse text-center tabular-nums">
        <thead>
          <tr className="text-gray-400">
            <th className="w-7 font-normal" title="ISO week">
              Wk
            </th>
            {HEAD.map((d) => (
              <th key={d} className="font-normal">
                {d}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {monthWeeks(month).map((week) => (
            <tr key={week[0]}>
              <td className="text-[10px] text-gray-400">{String(isoWeek(week[0]!)).padStart(2, "0")}</td>
              {week.map((date) => {
                const outside = monthOf(date) !== month;
                return (
                  <td key={date} className="p-0">
                    <button
                      type="button"
                      onClick={() => onPick(date)}
                      title={date}
                      className={`mx-auto flex h-6 w-6 items-center justify-center rounded-full ${
                        date === selected
                          ? "bg-blue-600 font-semibold text-white"
                          : date === today
                            ? "font-semibold text-blue-700 ring-1 ring-blue-400"
                            : outside
                              ? "text-gray-300 hover:bg-gray-200"
                              : "text-gray-700 hover:bg-gray-200"
                      }`}
                    >
                      {Number(date.slice(8))}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
