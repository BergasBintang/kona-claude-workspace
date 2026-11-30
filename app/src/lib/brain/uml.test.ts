import { test } from "node:test";
import assert from "node:assert/strict";
import { layoutGraph } from "./graph.ts";
import { describeRecord, parseClass, parseEr } from "./uml.ts";

const cls = (src: string) => { const r = parseClass(src); assert.ok(r.ok, r.ok ? "" : r.error); return r.graph; };
const er = (src: string) => { const r = parseEr(src); assert.ok(r.ok, r.ok ? "" : r.error); return r.graph; };
const bad = (r: ReturnType<typeof parseClass>) => { assert.ok(!r.ok, "should not parse"); return r.ok ? "" : r.error; };

test("a class diagram reads classes, their fields and methods, notes and every kind of arrow", () => {
  const g = cls(`classDiagram
    direction LR
    class Animal {
      <<abstract>>
      +String name
      +int age
      +eat() void
    }
    class Dog
    Dog : +bark() void
    Animal <|-- Dog
    Dog "1" *-- "many" Leg : has
    Owner o-- Dog
    Dog --> Food
    Dog ..> Vet : visits
    Cat ..|> Animal
    Cat -- Dog
    class Box~T~ {
      +List~T~ items
    }`);
  assert.equal(g.dir, "LR");
  const animal = g.nodes.find((n) => n.id === "Animal")!;
  assert.deepEqual(animal.record, { title: "Animal", note: "<<abstract>>", sections: [["+String name", "+int age"], ["+eat() void"]] });
  assert.deepEqual(g.nodes.find((n) => n.id === "Dog")!.record!.sections, [["+bark() void"]]);
  assert.equal(g.nodes.find((n) => n.id === "Box")!.label, "Box<T>");
  assert.deepEqual(g.nodes.find((n) => n.id === "Box")!.record!.sections, [["+List<T> items"]]);
  const e = (a: string, b: string) => g.edges.find((x) => x.from === a && x.to === b)!;
  assert.deepEqual(e("Animal", "Dog").ends, ["triangle", "none"]);
  assert.deepEqual([e("Dog", "Leg").ends, e("Dog", "Leg").startText, e("Dog", "Leg").endText, e("Dog", "Leg").label], [["diamond", "none"], "1", "many", "has"]);
  assert.deepEqual(e("Owner", "Dog").ends, ["diamondOpen", "none"]);
  assert.deepEqual(e("Dog", "Food").ends, ["none", "arrow"]);
  assert.deepEqual([e("Dog", "Vet").ends, e("Dog", "Vet").line], [["none", "arrow"], "dotted"]);
  assert.deepEqual([e("Cat", "Animal").ends, e("Cat", "Animal").line], [["none", "triangle"], "dotted"]);
  assert.deepEqual(e("Cat", "Dog").ends, ["none", "none"]);
});

test("a class diagram that cannot be read says which line and what to write", () => {
  assert.match(bad(parseClass("classDiagram\n  Dog is an Animal")), /Line 2.*not a class, a member or an arrow/);
  assert.match(bad(parseClass("classDiagram\n  class Dog {\n    +bark()")), /never closed/);
  assert.match(bad(parseClass("classDiagram")), /no classes/);
  assert.match(bad(parseClass("flowchart TD\n A-->B")), /starts with "classDiagram"/);
});

test("an entity diagram reads entities, attributes with keys, and the four ends of a relationship", () => {
  const g = er(`erDiagram
    CUSTOMER ||--o{ ORDER : places
    ORDER ||--|{ LINE_ITEM : contains
    CUSTOMER }|..|{ DELIVERY_ADDRESS : uses
    PRODUCT |o--o| SUPPLIER : "comes from"
    CUSTOMER {
      string name PK
      string email UK, FK "the login"
      int age
    }
    LONELY`);
  assert.equal(g.dir, "LR");
  assert.deepEqual(g.nodes.find((n) => n.id === "CUSTOMER")!.record!.sections, [["string name  PK", "string email  UK,FK", "int age"]]);
  assert.ok(g.nodes.some((n) => n.id === "LONELY"), "an entity with nothing said about it is still a box");
  const e = (a: string, b: string) => g.edges.find((x) => x.from === a && x.to === b)!;
  assert.deepEqual(e("CUSTOMER", "ORDER").ends, ["one", "zeroMany"]);
  assert.equal(e("CUSTOMER", "ORDER").label, "places");
  assert.deepEqual(e("ORDER", "LINE_ITEM").ends, ["one", "many"]);
  assert.deepEqual([e("CUSTOMER", "DELIVERY_ADDRESS").ends, e("CUSTOMER", "DELIVERY_ADDRESS").line], [["many", "many"], "dotted"]);
  assert.deepEqual([e("PRODUCT", "SUPPLIER").ends, e("PRODUCT", "SUPPLIER").label], [["zeroOne", "zeroOne"], "comes from"]);
});

test("an entity diagram that cannot be read says which line and what to write", () => {
  const b = (src: string) => { const r = parseEr(src); assert.ok(!r.ok); return r.ok ? "" : r.error; };
  assert.match(b("erDiagram\n  A ||--o{"), /Line 2.*not an entity or a relationship/);
  assert.match(b("erDiagram\n  A {\n    justone\n  }"), /not an attribute/);
  assert.match(b("erDiagram\n  A {\n    string x"), /never closed/);
  assert.match(b("erDiagram"), /no entities/);
});

test("class and entity boxes are laid out tall enough for their rows, with no two touching", () => {
  const g = cls(`classDiagram
    class A {
      +int one
      +two()
      +three()
    }
    class B {
      +int x
    }
    class C
    A <|-- B
    A <|-- C
    B --> C`);
  const l = layoutGraph(g);
  const rec = l.nodes.find((n) => n.id === "A")!;
  assert.ok(rec.h > 30 + 3 * 17, "the box holds its title and every row");
  for (let i = 0; i < l.nodes.length; i++) for (let j = i + 1; j < l.nodes.length; j++) {
    const a = l.nodes[i], b = l.nodes[j];
    assert.ok(!(Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.y - b.y) < (a.h + b.h) / 2), `${a.id} and ${b.id} overlap`);
  }
});

test("the words at the two ends of an arrow are placed beside the boxes", () => {
  const g = cls(`classDiagram
    A "1" --> "many" B : owns`);
  const l = layoutGraph(g);
  const e = l.edges[0], a = l.nodes.find((n) => n.id === "A")!, b = l.nodes.find((n) => n.id === "B")!;
  assert.ok(e.startLabel && e.endLabel);
  assert.ok(e.startLabel!.y > a.y && e.startLabel!.y < b.y, "the first count is under A, on the arrow");
  assert.ok(e.endLabel!.y < b.y && e.endLabel!.y > a.y, "the second count is over B, on the arrow");
});

test("a record is described by its name, note and rows", () => {
  assert.equal(describeRecord({ title: "Dog", note: "<<x>>", sections: [["+a"], ["+b()"]] }), "Dog <<x>>: +a; +b()");
  assert.equal(describeRecord({ title: "Dog", sections: [] }), "Dog");
});
