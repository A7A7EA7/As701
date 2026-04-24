import { useState } from "react";
import { useSendAdminBroadcast, useGetAdminStats } from "@workspace/api-client-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { Radio, Users, CheckCircle2, XCircle, Clock } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

export function Broadcast() {
  const [text, setText] = useState("");
  const { toast } = useToast();
  const sendBroadcast = useSendAdminBroadcast();
  const { data: stats } = useGetAdminStats();

  const handleSend = () => {
    if (!text.trim()) return;
    if (!confirm("Are you sure you want to send this message to ALL bot users?")) return;

    sendBroadcast.mutate(
      { data: { text } },
      {
        onSuccess: () => {
          setText("");
          toast({ title: "Broadcast process completed" });
        },
        onError: () => {
          toast({ variant: "destructive", title: "Broadcast failed" });
        }
      }
    );
  };

  const result = sendBroadcast.data;

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500 max-w-3xl">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Mass Broadcast</h1>
        <p className="text-muted-foreground mt-1">Send a markdown-formatted message to all users.</p>
      </div>

      <div className="grid gap-6">
        <Card className="border-border/50 shadow-sm">
          <CardHeader>
            <CardTitle className="text-lg flex items-center gap-2">
              <Radio className="w-5 h-5 text-primary" />
              Compose Message
            </CardTitle>
            <CardDescription>
              Supports Telegram MarkdownV2 (e.g. *bold*, _italic_, [link](url)).
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Textarea
              placeholder="Enter your message here..."
              className="min-h-[200px] bg-background font-mono text-sm resize-y"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </CardContent>
          <CardFooter className="flex justify-between items-center bg-muted/30 border-t border-border pt-6">
            <div className="flex items-center text-sm text-muted-foreground gap-2">
              <Users className="w-4 h-4" />
              <span>Target audience: <strong>{stats?.uniqueUsers?.toLocaleString() ?? "..."} users</strong></span>
            </div>
            <Button 
              onClick={handleSend} 
              disabled={sendBroadcast.isPending || !text.trim()}
              className="min-w-[120px]"
            >
              {sendBroadcast.isPending ? "Sending..." : "Send Broadcast"}
            </Button>
          </CardFooter>
        </Card>

        {result && (
          <Alert className="bg-primary/5 border-primary/20">
            <CheckCircle2 className="h-4 w-4 text-primary" />
            <AlertTitle className="text-primary font-semibold">Broadcast Complete</AlertTitle>
            <AlertDescription className="mt-2 text-sm text-foreground space-y-2">
              <div className="grid grid-cols-3 gap-4 pt-2">
                <div className="flex flex-col">
                  <span className="text-muted-foreground text-xs uppercase font-medium">Attempted</span>
                  <span className="font-mono text-lg">{result.attempted.toLocaleString()}</span>
                </div>
                <div className="flex flex-col">
                  <span className="text-muted-foreground text-xs uppercase font-medium">Delivered</span>
                  <span className="font-mono text-lg text-green-600">{result.delivered.toLocaleString()}</span>
                </div>
                <div className="flex flex-col">
                  <span className="text-muted-foreground text-xs uppercase font-medium">Failed</span>
                  <span className="font-mono text-lg text-red-600">{result.failed.toLocaleString()}</span>
                </div>
              </div>
            </AlertDescription>
          </Alert>
        )}
      </div>
    </div>
  );
}
