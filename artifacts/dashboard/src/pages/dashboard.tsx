import { useGetAdminStats } from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Users, Link as LinkIcon, AlertTriangle, Ban, MousePointerClick, PlayCircle, EyeOff, ShieldAlert } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";

export function Dashboard() {
  const { data: stats, isLoading, isError } = useGetAdminStats();

  if (isError) {
    return (
      <div className="p-8 text-center text-destructive">
        <AlertTriangle className="w-8 h-8 mx-auto mb-4 opacity-50" />
        <h2 className="font-semibold">Failed to load statistics</h2>
        <p className="text-sm text-muted-foreground mt-2">Please try refreshing the page.</p>
      </div>
    );
  }

  if (isLoading || !stats) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Overview</h1>
          <p className="text-muted-foreground mt-1">Real-time bot performance and moderation metrics.</p>
        </div>
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <Card key={i}><CardContent className="p-6"><Skeleton className="h-16 w-full" /></CardContent></Card>
          ))}
        </div>
      </div>
    );
  }

  const statCards = [
    { title: "Total Users", value: stats.uniqueUsers, icon: Users, color: "text-blue-500" },
    { title: "Bot Starts", value: stats.totalStarts, icon: PlayCircle, color: "text-green-500" },
    { title: "Links Sent", value: stats.totalLinks, icon: LinkIcon, color: "text-purple-500" },
    { title: "Total Clicks", value: stats.totalClicks, icon: MousePointerClick, color: "text-amber-500" },
    { title: "Link Opens", value: stats.totalLinkOpens, icon: MousePointerClick, color: "text-orange-500" },
    { title: "Active Warnings", value: stats.activeWarningPoints, icon: AlertTriangle, color: "text-yellow-500" },
    { title: "Total Bans", value: stats.totalBans, icon: Ban, color: "text-red-500" },
    { title: "Total Mutes", value: stats.totalMutes, icon: EyeOff, color: "text-stone-500" },
  ];

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Overview</h1>
        <p className="text-muted-foreground mt-1">Real-time bot performance and moderation metrics.</p>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {statCards.map((stat, idx) => (
          <Card key={idx} className="overflow-hidden border-border/50 shadow-sm">
            <CardContent className="p-6 flex flex-row items-center justify-between">
              <div className="space-y-1">
                <p className="text-sm font-medium text-muted-foreground">{stat.title}</p>
                <div className="text-2xl font-bold">{stat.value.toLocaleString()}</div>
              </div>
              <div className={`p-3 rounded-full bg-muted/50 ${stat.color}`}>
                <stat.icon className="w-5 h-5" />
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card className="border-border/50 shadow-sm">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <ShieldAlert className="w-5 h-5 text-muted-foreground" />
              Moderation Activity
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-border pb-4">
                <span className="text-muted-foreground">Total Warnings Issued</span>
                <span className="font-semibold">{stats.totalWarnings.toLocaleString()}</span>
              </div>
              <div className="flex items-center justify-between border-b border-border pb-4">
                <span className="text-muted-foreground">Users With Warnings</span>
                <span className="font-semibold">{stats.usersWithWarnings.toLocaleString()}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Total Kicks</span>
                <span className="font-semibold">{stats.totalKicks.toLocaleString()}</span>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="border-border/50 shadow-sm">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <MousePointerClick className="w-5 h-5 text-muted-foreground" />
              Top Performing Offers
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {stats.topOffers.length === 0 ? (
              <div className="p-8 text-center text-muted-foreground text-sm">
                No click data available yet.
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="w-12 text-center">#</TableHead>
                    <TableHead>Offer Title</TableHead>
                    <TableHead className="text-right">Clicks</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {stats.topOffers.map((offer, i) => (
                    <TableRow key={offer.index}>
                      <TableCell className="text-center font-medium text-muted-foreground">
                        {i + 1}
                      </TableCell>
                      <TableCell className="font-medium">{offer.title}</TableCell>
                      <TableCell className="text-right font-mono">
                        {offer.clicks.toLocaleString()}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
