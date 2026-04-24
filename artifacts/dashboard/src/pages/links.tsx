import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { 
  useGetAdminLinks, 
  useCreateAdminLink, 
  useUpdateAdminLink, 
  useDeleteAdminLink, 
  useResetAdminLinkClicks,
  getGetAdminLinksQueryKey,
  getGetAdminStatsQueryKey
} from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { Trash2, Edit2, RotateCcw, Plus, Link as LinkIcon, ExternalLink } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";

export function Links() {
  const { data, isLoading } = useGetAdminLinks();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const createLink = useCreateAdminLink();
  const updateLink = useUpdateAdminLink();
  const deleteLink = useDeleteAdminLink();
  const resetClicks = useResetAdminLinkClicks();

  const [newTitle, setNewTitle] = useState("");
  const [newUrl, setNewUrl] = useState("");

  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editUrl, setEditUrl] = useState("");

  const refreshData = () => {
    queryClient.invalidateQueries({ queryKey: getGetAdminLinksQueryKey() });
    queryClient.invalidateQueries({ queryKey: getGetAdminStatsQueryKey() });
  };

  const handleAddLink = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle || !newUrl) return;

    createLink.mutate(
      { data: { title: newTitle, url: newUrl } },
      {
        onSuccess: () => {
          setNewTitle("");
          setNewUrl("");
          refreshData();
          toast({ title: "Link created successfully" });
        }
      }
    );
  };

  const handleEditOpen = (link: any) => {
    setEditingIndex(link.index);
    setEditTitle(link.title);
    setEditUrl(link.url);
  };

  const handleEditSubmit = () => {
    if (editingIndex === null) return;

    updateLink.mutate(
      { index: editingIndex, data: { title: editTitle, url: editUrl } },
      {
        onSuccess: () => {
          setEditingIndex(null);
          refreshData();
          toast({ title: "Link updated successfully" });
        }
      }
    );
  };

  const handleDelete = (index: number) => {
    if (!confirm("Delete this link?")) return;
    deleteLink.mutate(
      { index },
      {
        onSuccess: () => {
          refreshData();
          toast({ title: "Link deleted" });
        }
      }
    );
  };

  const handleResetClicks = (index?: number) => {
    if (!confirm(index !== undefined ? "Reset clicks for this link?" : "Reset ALL link clicks?")) return;
    
    resetClicks.mutate(
      { data: { index: index ?? null } },
      {
        onSuccess: () => {
          refreshData();
          toast({ title: "Clicks reset successfully" });
        }
      }
    );
  };

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Offer Links</h1>
          <p className="text-muted-foreground mt-1">Manage the loan offers shown to users.</p>
        </div>
        <Button 
          variant="outline" 
          onClick={() => handleResetClicks()}
          disabled={resetClicks.isPending || !data?.links?.length}
        >
          <RotateCcw className="w-4 h-4 mr-2" />
          Reset All Clicks
        </Button>
      </div>

      <div className="grid gap-6 md:grid-cols-3">
        <Card className="md:col-span-1 border-border/50 shadow-sm h-fit">
          <CardHeader>
            <CardTitle className="text-lg">Add New Link</CardTitle>
            <CardDescription>Create a new tracking link for the bot.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleAddLink} className="space-y-4">
              <div className="space-y-2">
                <Input
                  placeholder="Offer Title"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  className="bg-background"
                />
              </div>
              <div className="space-y-2">
                <Input
                  placeholder="Target URL (https://...)"
                  type="url"
                  value={newUrl}
                  onChange={(e) => setNewUrl(e.target.value)}
                  className="bg-background"
                />
              </div>
              <Button type="submit" className="w-full" disabled={createLink.isPending || !newTitle || !newUrl}>
                <Plus className="w-4 h-4 mr-2" />
                Add Link
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card className="md:col-span-2 border-border/50 shadow-sm">
          <CardContent className="p-0">
            {isLoading ? (
              <div className="p-8 text-center text-muted-foreground">Loading...</div>
            ) : !data?.links?.length ? (
              <div className="p-12 text-center">
                <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center mx-auto mb-4">
                  <LinkIcon className="w-6 h-6 text-muted-foreground" />
                </div>
                <h3 className="text-lg font-semibold">No links active</h3>
                <p className="text-muted-foreground text-sm mt-1">Add your first loan offer link to get started.</p>
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="w-12 text-center">ID</TableHead>
                    <TableHead>Details</TableHead>
                    <TableHead className="text-right">Clicks</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.links.map((link) => (
                    <TableRow key={link.index}>
                      <TableCell className="text-center font-medium text-muted-foreground">
                        {link.index}
                      </TableCell>
                      <TableCell>
                        <div className="font-medium text-foreground">{link.title}</div>
                        <div className="text-xs text-muted-foreground flex items-center gap-1 mt-1">
                          <ExternalLink className="w-3 h-3" />
                          <span className="truncate max-w-[200px]">{link.url}</span>
                        </div>
                      </TableCell>
                      <TableCell className="text-right font-mono">
                        <div className="inline-flex items-center gap-2">
                          {link.clicks.toLocaleString()}
                          <Button 
                            variant="ghost" 
                            size="icon" 
                            className="h-6 w-6 text-muted-foreground hover:text-foreground"
                            onClick={() => handleResetClicks(link.index)}
                            title="Reset clicks"
                          >
                            <RotateCcw className="w-3 h-3" />
                          </Button>
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-2">
                          <Button 
                            variant="ghost" 
                            size="icon"
                            onClick={() => handleEditOpen(link)}
                          >
                            <Edit2 className="w-4 h-4" />
                          </Button>
                          <Button 
                            variant="ghost" 
                            size="icon"
                            className="text-destructive hover:text-destructive hover:bg-destructive/10"
                            onClick={() => handleDelete(link.index)}
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>

      <Dialog open={editingIndex !== null} onOpenChange={(open) => !open && setEditingIndex(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Link #{editingIndex}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <label className="text-sm font-medium">Title</label>
              <Input
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">URL</label>
              <Input
                type="url"
                value={editUrl}
                onChange={(e) => setEditUrl(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditingIndex(null)}>Cancel</Button>
            <Button onClick={handleEditSubmit} disabled={updateLink.isPending}>Save Changes</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
