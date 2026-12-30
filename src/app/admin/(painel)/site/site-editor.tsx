"use client";

import { useRef, useState } from "react";
import { Button, Collapsible, EmptyState, Field, Input, Tabs, Text, Textarea, toast } from "uizg";
import { isVideo } from "@/lib/catalog";
import type { ItemState } from "../components/actions";
import css from "../components/admin.module.css";
import { ItemListWithArchive } from "../components/item-list";
import { EditDrawer, run, SaveBar, toastError, useDraft, useErrorFocus } from "../components/save";
import { saveGalleryItem, saveTexts, type GalleryInput } from "./actions";
import { isMediaPath, sections, seoFields, type FieldInfo } from "./fields";
import { MediaField, type MediaStatus } from "./media-field";

type GalleryItem = Omit<GalleryInput, "id"> & { id: number; state: ItemState };
type Props = { texts: Record<string, string>; versions: Record<string, string>; others: FieldInfo[]; gallery: GalleryItem[]; canUpload: boolean };

const external = { target: "_blank", rel: "noopener" };
const mediaMessage = (status: MediaStatus) => (status === "erro" ? "Há uma imagem ou vídeo que não abre. Corrige-o antes de gravar." : "Espera que a imagem ou o vídeo acabe de carregar.");

export function SiteEditor({ texts, versions, others, gallery, canUpload }: Props) {
  const [tab, setTab] = useState("textos");
  const { draft, base, version, dirty, setDraft, discard, saved } = useDraft(texts, JSON.stringify(versions));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [media, setMedia] = useState<Record<string, MediaStatus>>({});
  const [saving, setSaving] = useState(false);
  const root = useErrorFocus<HTMLFieldSetElement>(errors);

  const save = async () => {
    const changed = Object.fromEntries(Object.entries(draft).filter(([path, text]) => text !== base[path]));
    const blocked = Object.keys(changed).map((path) => media[path]).find((status) => status && status !== "ok");
    if (blocked) return toastError(mediaMessage(blocked));
    setSaving(true);
    const result = await run(() => saveTexts(changed, JSON.parse(version)));
    setSaving(false);
    if (!result.ok) {
      const fields = result.fields ?? {};
      if (Object.keys(fields).length) setTab(Object.keys(fields)[0].startsWith("seo.") ? "seo" : "textos");
      setErrors(fields);
      return toastError(result.error);
    }
    setErrors({});
    saved();
    toast("Textos gravados. Já estão no site.");
  };

  const field = ({ path, label, hint, max, long, optional }: FieldInfo) => {
    if (draft[path] === undefined) return null;
    const value = draft[path];
    const set = (text: string) => setDraft((all) => ({ ...all, [path]: text }));
    if (isMediaPath(path))
      return <MediaField key={path} label={label} hint={hint} value={value} error={errors[path]} canUpload={canUpload} imageOnly={path.startsWith("seo.")} onChange={set} onStatus={(status) => setMedia((all) => ({ ...all, [path]: status }))} />;
    const count = max && `${value.length} de ${max} caracteres${value.length > max ? ": está comprido, pode ficar cortado" : ""}.`;
    const note = errors[path] ?? [hint, optional && "Pode ficar vazio.", count].filter(Boolean).join(" ");
    return (
      <Field key={path} label={label} error={!!errors[path]} hint={note || undefined}>
        {long ? <Textarea value={value} minHeight="4em" onChange={(e) => set(e.target.value)} /> : <Input value={value} onChange={(e) => set(e.target.value)} />}
      </Field>
    );
  };

  return (
    <div className={css.page}>
      <div className={css.header}><Text size="title" as="h1">Site</Text><Button href="/" {...external} variant="ghost" trailingIcon="arrowUpRight">Ver o site</Button></div>
      <div style={{ overflowX: "auto" }}>
        <Tabs aria-label="Site" value={tab} onChange={setTab} items={[{ value: "textos", label: "Textos" }, { value: "galeria", label: "Galeria" }, { value: "seo", label: "SEO e partilha" }]} />
      </div>
      {tab === "galeria" && <Gallery items={gallery} canUpload={canUpload} />}
      <fieldset ref={root} disabled={saving} hidden={tab === "galeria"} className={`${css.fields} ${css.stack}`} style={tab === "galeria" ? { display: "none" } : undefined}>
        {tab === "textos" && [...sections, ...(others.length ? [{ title: "Outros textos", fields: others }] : [])].map((section, i) => {
          const wrong = section.fields.some((f) => errors[f.path]);
          // A chave muda quando há erros, para a secção abrir com o campo à vista.
          return (
            <Collapsible key={`${section.title}${wrong}`} variant="panel" title={section.title} defaultOpen={i === 0 || wrong}>
              <div className={css.stack}>{section.fields.map(field)}</div>
            </Collapsible>
          );
        })}
        {tab === "seo" && (
          <>
            {seoFields.map(field)}
            <section className={css.tight} aria-label="Pré-visualização da partilha">
              <Text weight="medium">Como aparece ao partilhar no WhatsApp</Text>
              <div className={css.share}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={draft["seo.shareImageUrl"]} alt="" />
                <div>
                  <Text size="xs" tone="muted">buefit.com</Text>
                  <Text weight="bold" className={css.wrap}>{draft["seo.homeTitle"]}</Text>
                  <Text size="sm" className={css.wrap}>{draft["seo.description"]}</Text>
                </div>
              </div>
            </section>
          </>
        )}
      </fieldset>
      <SaveBar dirty={dirty} saving={saving} onSave={save} onDiscard={() => { discard(); setErrors({}); }} />
    </div>
  );
}

function Gallery({ items, canUpload }: { items: GalleryItem[]; canUpload: boolean }) {
  const [editing, setEditing] = useState<{ id: number | null } | null>(null);
  const newItem = useRef<HTMLButtonElement>(null);
  return (
    <section className={css.stack} aria-label="Galeria">
      <div className={css.header}><Text tone="muted">Fotos e vídeos do fim da página inicial, por esta ordem.</Text><Button ref={newItem} variant="fill" color="primary" icon="plus" onClick={() => setEditing({ id: null })}>Nova foto ou vídeo</Button></div>
      <ItemListWithArchive grid list="galleryItems" label="Galeria"
        empty={<EmptyState icon="image" title="A galeria está vazia" description="Não aparece no site enquanto não tiver fotos ou vídeos."
          actions={<Button icon="plus" onClick={() => { newItem.current?.focus(); setEditing({ id: null }); }}>Adicionar foto</Button>} />}
        onEdit={(id) => setEditing({ id: Number(id) })}
        items={items.map((g) => ({
          id: String(g.id), name: g.alt, state: g.state,
          // eslint-disable-next-line @next/next/no-img-element
          leading: isVideo(g.url) && !g.posterUrl ? <span className={css.thumb} /> : <img className={css.thumb} src={isVideo(g.url) ? g.posterUrl : g.url} alt="" loading="lazy" draggable={false} />,
          detail: isVideo(g.url) ? <Text size="sm" tone="muted">Vídeo</Text> : undefined,
        }))} />
      {editing && <GalleryDrawer item={items.find((g) => g.id === editing.id)} canUpload={canUpload} onClose={() => setEditing(null)} />}
    </section>
  );
}

function GalleryDrawer({ item, canUpload, onClose }: { item?: GalleryItem; canUpload: boolean; onClose: () => void }) {
  const initial = { url: item?.url ?? "", posterUrl: item?.posterUrl ?? "", alt: item?.alt ?? "", linkUrl: item?.linkUrl ?? "" };
  const [value, setValue] = useState(initial);
  const [status, setStatus] = useState<{ url: MediaStatus; poster: MediaStatus }>({ url: "ok", poster: "ok" });
  const set = (patch: Partial<typeof initial>) => setValue((v) => ({ ...v, ...patch }));
  const video = isVideo(value.url.trim());
  return (
    <EditDrawer title={item ? "Editar foto ou vídeo" : "Nova foto ou vídeo"} dirty={JSON.stringify(value) !== JSON.stringify(initial)} onClose={onClose}
      onSave={async () => {
        const blocked = [status.url, video ? status.poster : "ok"].find((s) => s !== "ok") as MediaStatus | undefined;
        if (blocked) return { ok: false, error: mediaMessage(blocked) };
        const result = await saveGalleryItem({ id: item?.id ?? null, ...value });
        if (result.ok) toast("Galeria gravada.");
        return result;
      }}>
      {(errors) => (
        <>
          <MediaField label="Foto ou vídeo" value={value.url} error={errors.url} canUpload={canUpload} onChange={(url) => set({ url })} onStatus={(url) => setStatus((s) => ({ ...s, url }))} />
          {video && <MediaField imageOnly label="Imagem de capa" hint="Aparece enquanto o vídeo carrega." value={value.posterUrl} error={errors.posterUrl} canUpload={canUpload} onChange={(posterUrl) => set({ posterUrl })} onStatus={(poster) => setStatus((s) => ({ ...s, poster }))} />}
          <Field label="Descrição" error={!!errors.alt} hint={errors.alt ?? "O que se vê, para quem não vê a imagem. Ex.: Poke bowl de salmão."}><Input value={value.alt} maxLength={200} onChange={(e) => set({ alt: e.target.value })} /></Field>
          <Field label="Link (opcional)" error={!!errors.linkUrl} hint={errors.linkUrl ?? "Por exemplo, a publicação. Sem link, abre o Instagram da Bué FIT!."}><Input value={value.linkUrl} inputMode="url" onChange={(e) => set({ linkUrl: e.target.value })} /></Field>
        </>
      )}
    </EditDrawer>
  );
}
