import { redirect } from "next/navigation";
import { Store } from "@/client/store/Store";

type Params = Record<string, string | string[] | undefined>;

export default async function Page({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  // Deadshift used to live here; old invite links like `/?room=ABCD` must still land in the room.
  if (params.room !== undefined) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      for (const v of Array.isArray(value) ? value : value === undefined ? [] : [value]) query.append(key, v);
    }
    redirect(`/deadshift?${query}`);
  }
  return <Store />;
}
