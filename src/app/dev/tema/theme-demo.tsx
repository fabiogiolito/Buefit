"use client";

import { useState } from "react";
import {
  Badge, Banner, Button, Card, Checkbox, Choice, confirm, Confirmer, Divider, Drawer, EmptyState, Field, Input, Modal, NumberInput,
  Progress, Radio, Segmented, Select, StatTile, Switch, Table, Tabs, Text, Textarea, toast, Toaster,
} from "uizg";

const colors = ["default", "primary", "success", "warning", "danger"] as const;
const row = { display: "flex", flexWrap: "wrap", gap: "var(--inline-gap)", alignItems: "center" } as const;
const stack = { display: "grid", gap: "var(--stack-gap)" } as const;
const swatches = ["bg", "surface", "surface-hover", "raised", "border", "border-strong", "text", "text-muted", "text-subtle", ...colors.slice(1)];

export function ThemeDemo() {
  const [modal, setModal] = useState(false);
  const [drawer, setDrawer] = useState(false);
  return (
    <main style={{ ...stack, gap: "var(--section-gap)", maxWidth: 960, margin: "0 auto", padding: "var(--page-padding) var(--space-4)" }}>
      <div style={stack}>
        <Text size="display">Comida a sério, pronta para a tua semana</Text>
        <Text size="title">Título em Baloo 2: açorda, pão, maçã</Text>
        <Text relaxed>Texto em Nunito. Marmitas e poke bowls por encomenda, entregues em tua casa por 7,60 €.</Text>
        <Text tone="muted">Texto secundário</Text>
        <Text tone="subtle" size="sm">Texto discreto, pequeno</Text>
        <Text size="label">Etiqueta</Text>
      </div>
      <div style={row}>
        {swatches.map((name) => (
          <div key={name}>
            <div style={{ width: 72, height: 48, borderRadius: "var(--radius)", border: "1px solid var(--color-border)", background: `var(--color-${name})` }} />
            <Text size="xs">{name}</Text>
          </div>
        ))}
      </div>
      <div style={stack}>
        {(["fill", "default", "outline", "flat", "ghost"] as const).map((variant) => (
          <div key={variant} style={row}>{colors.map((color) => <Button key={color} variant={variant} color={color}>{variant} {color}</Button>)}</div>
        ))}
        <div style={row}>
          <Button size="sm" icon="plus">Pequeno</Button>
          <Button size="lg" variant="fill" color="primary" trailingIcon="arrowRight">Encomendar</Button>
          <Button icon="plus" aria-label="Adicionar" />
          <Button disabled>Desativado</Button>
        </div>
        <div style={row}>{colors.map((color) => <Badge key={color} color={color}>{color}</Badge>)}{colors.map((color) => <Badge key={color} variant="fill" color={color}>{color}</Badge>)}</div>
      </div>
      <div style={{ ...stack, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 280px), 1fr))", alignItems: "start" }}>
        <Card title="Campos" description="Formulário">
          <div style={stack}>
            <Field label="Nome" hint="Como te devemos chamar"><Input placeholder="Nome" /></Field>
            <Field label="Telemóvel" hint="Número inválido" error><Input defaultValue="12" /></Field>
            <Field label="Zona"><Select options={[{ value: "1", label: "Lisboa" }, { value: "2", label: "Sintra" }]} placeholder="Escolher zona" /></Field>
            <Field label="Quantidade"><NumberInput defaultValue={5} min={1} /></Field>
            <Field label="Notas"><Textarea /></Field>
          </div>
        </Card>
        <Card title="Escolhas">
          <div style={stack}>
            <Checkbox label="Sem glúten" defaultChecked />
            <Radio name="r" label="Arroz" defaultChecked />
            <Radio name="r" label="Quinoa" />
            <Switch label="Ativo" defaultChecked />
            <Choice type="radio" name="c" title="Marmita M" description="300 g" trailing="7,60 €" defaultChecked />
            <Choice type="radio" name="c" title="Marmita L" description="400 g" trailing="9,00 €" />
            <Segmented aria-label="Tamanho" items={[{ value: "M", label: "M" }, { value: "L", label: "L" }]} defaultValue="M" />
            <Progress value={7} max={10} color="primary" label="Pacote de 10" />
          </div>
        </Card>
        <StatTile label="Encomendas" value="42" delta={12} caption="esta semana" />
        <EmptyState title="Sem pedidos" description="Ainda não há pedidos para este dia." bordered />
      </div>
      <div style={stack}>
        {colors.map((color) => <Banner key={color} color={color} title={`Aviso ${color}`} description="Com uma linha de explicação." />)}
      </div>
      <Tabs aria-label="Exemplo" items={[{ value: "a", label: "Marmitas" }, { value: "b", label: "Pokes" }]} defaultValue="a" />
      <Table
        columns={[{ key: "n", header: "Pedido" }, { key: "c", header: "Cliente" }, { key: "t", header: "Total", align: "end" }]}
        rows={[{ n: "#0042", c: "Exemplo", t: "42,00 €" }, { n: "#0043", c: "Exemplo", t: "18,50 €" }]}
        rowKey={(r) => r.n}
      />
      <Divider />
      <div style={row}>
        <Button onClick={() => setModal(true)}>Janela</Button>
        <Button onClick={() => setDrawer(true)}>Gaveta</Button>
        <Button onClick={() => toast("Adicionado à encomenda")}>Aviso breve</Button>
        <Button color="danger" onClick={() => confirm({ title: "Arquivar pedido?", confirmLabel: "Arquivar", cancelLabel: "Cancelar", danger: true })}>Confirmar</Button>
      </div>
      <Modal open={modal} onClose={() => setModal(false)} title="Janela">Conteúdo da janela.</Modal>
      <Drawer open={drawer} onClose={() => setDrawer(false)} title="Gaveta">Conteúdo da gaveta.</Drawer>
      <Toaster />
      <Confirmer />
    </main>
  );
}
