# dg-plantuml test note: PDF and HTML export (issue #16)

For export-manual-tests.ja.md. Each heading says what the export must show.

## 1. Sequence diagram with Japanese — Expected: a diagram

```plantuml
actor 利用者
participant "Joplin" as J
利用者 -> J : ノートを開く
J --> 利用者 : 図を表示する / 完成了 / 완료
note right of J : PDF にも出る
```

## 2. Class diagram — Expected: a diagram

```plantuml
class Customer {
  +name : String
}
class Order
Customer "1" --> "*" Order : places
```

## 3. Emoji and icon — Expected: a diagram with a smiley and a star

```plantuml
Alice -> Bob : <:smile:> hello <&star>
```

## 4. Syntax error — Expected: a red error box "PlantUML error", "Line 2: Syntax Error?"

```plantuml
@startuml
this is bad
@enduml
```

## 5. theme=dark — Expected: a dark diagram on a dark backdrop

```plantuml theme=dark
Alice -> Bob : dark
```

## 6. Built-in theme — Expected: a diagram in the cerulean colours (blue)

```plantuml
!theme cerulean
Alice -> Bob : themed
```

## 7. Mind map, align=left — Expected: a mind map on the left

```plantuml align=left
@startmindmap
* root
** child one
** child two
@endmindmap
```

## 8. Wide diagram — Expected: the whole diagram fits the page width (smaller text)

```plantuml
A -> B : one
B -> C : two
C -> D : three
D -> E : four
E -> F : five
F -> G : six
G -> H : seven
H -> I : eight
I -> J : nine
J -> K : ten
K -> L : eleven
L -> M : twelve
```

## 9. Not PlantUML — Expected: an ordinary code block

```json
{"stays": "a code block"}
```
