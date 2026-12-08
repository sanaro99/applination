"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, API_BASE } from "@/lib/api";

const connectionsKey = ["mcp-connections"];

export default function McpConnectionsPage() {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [canWrite, setCanWrite] = useState(false);
  const connections = useQuery({ queryKey: connectionsKey, queryFn: api.listMcpConnections });
  const create = useMutation({
    mutationFn: api.createMcpConnection,
    gcTime: 0,
    onSuccess: () => {
      setName("");
      setCanWrite(false);
      void queryClient.invalidateQueries({ queryKey: connectionsKey });
    },
    onError: (error) => toast.error(error.message),
  });
  const revoke = useMutation({
    mutationFn: api.revokeMcpConnection,
    onSuccess: (_result, id) => {
      if (create.data?.id === id) create.reset();
      void queryClient.invalidateQueries({ queryKey: connectionsKey });
      toast.success("Connection revoked");
    },
    onError: (error) => toast.error(error.message),
  });

  async function copy(value: string, message: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(message);
    } catch {
      toast.error("Couldn’t copy. Select and copy the value manually.");
    }
  }

  const created = create.data;
  const endpoint = typeof window === "undefined" ? "" : new URL(`${API_BASE}/api/mcp`, window.location.origin).href;

  return (
    <div className="mx-auto grid w-full max-w-3xl gap-5">
      <Card>
        <CardHeader>
          <CardTitle>Connect an MCP client</CardTitle>
          <p className="text-sm text-muted-foreground">
            Give a client access to your application tracker and recorded answers.
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="mcp-url">Streamable HTTP URL</Label>
            <div className="flex gap-2">
              <Input id="mcp-url" readOnly value={endpoint} />
              <Button variant="outline" type="button" onClick={() => void copy(endpoint, "URL copied")}>Copy</Button>
            </div>
          </div>
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (name.trim() && !create.isPending && !create.data) create.mutate({ name, can_write: canWrite });
            }}
          >
            <div className="space-y-2">
              <Label htmlFor="mcp-name">Connection name</Label>
              <Input id="mcp-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={100} required />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={canWrite} onChange={(event) => setCanWrite(event.target.checked)} />
              Allow creating and updating application records
            </label>
            <Button type="submit" disabled={!name.trim() || create.isPending || Boolean(create.data)}>
              {create.isPending ? "Creating…" : "Create connection"}
            </Button>
          </form>
          {created && (
            <div className="space-y-3 rounded-md border p-3">
              <Label htmlFor="mcp-token">Bearer token</Label>
              <p className="text-sm text-muted-foreground">
                Save this token in your client now. It’s shown once and expires after 90 days.
              </p>
              <div className="flex gap-2">
                <Input id="mcp-token" value={created.token} readOnly className="font-mono" autoComplete="off" />
                <Button
                  variant="outline"
                  onClick={() => void copy(created.token, "Token copied")}
                >
                  Copy
                </Button>
              </div>
              <Button variant="ghost" onClick={() => create.reset()}>Done</Button>
            </div>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Your connections</CardTitle></CardHeader>
        <CardContent>
          {connections.isPending && <p role="status" className="text-sm text-muted-foreground">Loading connections…</p>}
          {connections.isError && <p role="alert" className="text-sm text-destructive">{connections.error.message}</p>}
          {connections.isSuccess && connections.data.length === 0 && (
            <p className="text-sm text-muted-foreground">No connections yet.</p>
          )}
          <ul className="divide-y">
            {connections.data?.map((connection) => (
              <li key={connection.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0 space-y-1">
                  <p className="break-words text-sm font-medium">{connection.name}</p>
                  <p className="text-xs text-muted-foreground">
                    Expires {new Date(connection.expires_at).toLocaleDateString()}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="secondary">{connection.can_write ? "Read and write" : "Read only"}</Badge>
                  <Button variant="outline" size="sm" disabled={revoke.isPending} onClick={() => revoke.mutate(connection.id)}>
                    Revoke
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
