import { useQuery } from "@tanstack/react-query";
import { useBusinessNow } from "../../../hooks/useBusinessNow";
import { queryKeys } from "../../../lib/queryKeys";
import { getOperationalKpis } from "../../../services/kpiService";
import { addBusinessDaysChile, toBusinessDateChile } from "../../../utils/dateUtils";

/** KPIs operativos del período móvil `daysAgo` -> hoy (spec 147). */
export const useOperationalKpis = (daysAgo: number) => {
  const businessNow = useBusinessNow({ tickMs: null });
  const endDate = toBusinessDateChile(businessNow);
  const startDate = addBusinessDaysChile(endDate, -daysAgo);

  const query = useQuery({
    queryKey: queryKeys.operationalKpis(startDate, endDate),
    queryFn: () => getOperationalKpis({ startDate, endDate }),
    staleTime: 1000 * 60 * 5,
  });

  return { ...query, startDate, endDate };
};
