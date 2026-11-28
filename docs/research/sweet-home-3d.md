# Внос от Sweet Home 3D (.sh3d)

Проучване по issue #11. Въпросът: какво съдържа файлът `.sh3d`, как вратите се свързват със стените, защо при сегашния внос някои врати се губят и какво трябва за надежден внос в браузъра.

Всички източници са в официалния код на Sweet Home 3D (SVN в SourceForge), закован към **ревизия r9047**, за да не се местят редовете. По-долу `S/` означава
`https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/`.

> Оригиналният `Rila.sh3d` не беше намерен на тази машина, затова изводите за изгубените врати са хипотези, изведени от формата. Те не са проверени върху файла. В раздел 7 има скрипт за диагностика, който извежда само бройки.

---

## 1. Контейнерът: ZIP с `Home`, `Home.xml` и съдържание

- `.sh3d` е ZIP. `DefaultHomeOutputStream.writeHome` записва:
  1. запис **`Home`**: сериализиран Java обект (`ObjectOutputStream`);
  2. запис **`Home.xml`**: същият дом в XML, ако е подаден `HomeXMLExporter`;
  3. запис **`ContentDigests`**: SHA-1 на вложеното съдържание;
  4. записи за съдържание (3D модели, текстури, икони) с имена като `0`, `1`, `2/…`.
  Източник: [S/io/DefaultHomeOutputStream.java#l157](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/io/DefaultHomeOutputStream.java#l157) (редове 157–220).
- Самото приложение записва и двата записа. `SweetHome3D.getHomeRecorder()` създава `HomeFileRecorder(0, false, prefs, false, true, true)`, където петият аргумент е `preferXmlEntry = true` ([S/SweetHome3D.java#l199](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/SweetHome3D.java#l199), за компресирания вариант [#l209](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/SweetHome3D.java#l209)). Значението на флага: „an additional Home.xml entry will be saved in files and read in priority“ ([S/io/HomeFileRecorder.java#l126](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/io/HomeFileRecorder.java#l126)).
- При четене `Home.xml` има предимство пред `Home` ([S/io/DefaultHomeInputStream.java#l271](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/io/DefaultHomeInputStream.java#l271), редове 271–294).
- Нормалният запис използва ниво на компресия **0**, т.е. записите са `STORED` (първият аргумент на `HomeFileRecorder` по-горе). Ако потребителят избере компресиран запис, нивото е 9 и записите са `DEFLATE`. Парсерът трябва да чете и двата вида.
- **Изводи за нас.** Четем само `Home.xml`. Сериализираният `Home` е Java сериализация и в браузъра на практика не се чете. Ако в файла няма `Home.xml` (стар файл), молим потребителя да го отвори и запише отново в актуален Sweet Home 3D.

## 2. Схемата на `Home.xml`

DTD-то е в Javadoc на `HomeXMLHandler` ([S/io/HomeXMLHandler.java#l79](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/io/HomeXMLHandler.java#l79), редове 79–464). Отделен файл `SweetHome3D.dtd` в `io/` няма ([списък на директорията](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/io/)). `HomeXMLExporter` пише по същото DTD ([S/io/HomeXMLExporter.java#l62](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/io/HomeXMLExporter.java#l62)).

### 2.1 Корен `home`

```
<!ELEMENT home (..., level*, (pieceOfFurniture | doorOrWindow | furnitureGroup | light)*,
                wall*, room*, polyline*, dimensionLine*, label*)>
<!ATTLIST home version, name, wallHeight, selectedLevel, ...>
```
([#l80](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/io/HomeXMLHandler.java#l80))

- `wallHeight` е височината по подразбиране за стени без собствена `height` ([HomeXMLHandler.java#l903](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/io/HomeXMLHandler.java#l903), [S/model/Home.java#l1414](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/model/Home.java#l1414)).
- Редът на елементите при запис е: нива → мебели (вкл. врати и групи) → стени → стаи → … ([HomeXMLExporter.java#l131](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/io/HomeXMLExporter.java#l131)).
- Имената на елементите идват от класовете: `HomeDoorOrWindow` → `doorOrWindow`, `HomeFurnitureGroup` → `furnitureGroup`, `HomeLight` → `light` ([S/io/ObjectXMLExporter.java#l47](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/io/ObjectXMLExporter.java#l47)).

### 2.2 Единици и координати

- Всички дължини във файла са в **сантиметри**. `LengthUnit` само преобразува за показване: при милиметри `centimeterToUnit` връща `length * 10` ([S/model/LengthUnit.java#l98](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/model/LengthUnit.java#l98)). Изборът на единица в настройките не влияе на файла.
- Ъглите (`angle` на мебели и врати) са в **радиани** и се нормализират в [0, 2π) ([S/model/HomePieceOfFurniture.java#l1372](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/model/HomePieceOfFurniture.java#l1372)).
- Оста y на плана сочи **надолу**, както на екрана. Въртенето е `AffineTransform.getRotateInstance(angle, x, y)` ([HomePieceOfFurniture.java#l1807](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/model/HomePieceOfFurniture.java#l1807)). В `index.html` е същото (`toScreen` = `oy + y·s`), така че y не се обръща. Нужни са само `/100` и изместване на началото.

### 2.3 Стени `wall`

```
<!ATTLIST wall id ID #REQUIRED  level IDREF #IMPLIED
  wallAtStart IDREF #IMPLIED  wallAtEnd IDREF #IMPLIED
  xStart yStart xEnd yEnd thickness  #REQUIRED
  height heightAtEnd arcExtent        #IMPLIED  ...>
```
([HomeXMLHandler.java#l366](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/io/HomeXMLHandler.java#l366), парсване [#l1467](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/io/HomeXMLHandler.java#l1467)–1492)

- `xStart…yEnd` са краищата на **оста** на стената. `thickness` е общата дебелина, разположена симетрично около оста.
- `height` липсва → използва се `home@wallHeight` ([S/j3d/Wall3D.java#l1288](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/j3d/Wall3D.java#l1288)). Ако има `heightAtEnd`, `height` е височината в началото и стената е наклонена ([S/model/Wall.java#l419](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/model/Wall.java#l419)).
- `arcExtent` различно от 0 означава **извита** стена: дъга с този ъгъл в радиани ([Wall.java#l257](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/model/Wall.java#l257)). Нашата схема (`x1,y1,x2,y2,th`) е само за прави стени. Извита стена трябва да се разбие на отсечки или поне да се маркира в доклада.
- `wallAtStart` и `wallAtEnd` са препратки към съседните стени. Използват се за изчисляване на ъглите на многоъгълника на стената (`Wall.getPoints()`, [Wall.java#l766](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/model/Wall.java#l766)). При внос можем да ги пазим, за да знаем кои стени са свързани.
- `level` липсва → стената е на единственото (неявно) ниво.

### 2.4 Нива `level`

```
<!ATTLIST level id ID #REQUIRED name #REQUIRED elevation #REQUIRED
  floorThickness #REQUIRED height #REQUIRED elevationIndex "-1" visible viewable>
```
([HomeXMLHandler.java#l189](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/io/HomeXMLHandler.java#l189); значения [S/model/Level.java#l110](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/model/Level.java#l110)–151)

- Ако файлът няма `level`, домът е едноетажен и никой елемент няма атрибут `level`.
- Стени, мебели и стаи сочат нивото си с `level="…"`. Котата на мебел спрямо земята е `elevation + level.elevation` ([HomePieceOfFurniture.java#l928](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/model/HomePieceOfFurniture.java#l928)).
- Възможни са няколко нива на една и съща кота, подредени по `elevationIndex`. Така Sweet Home 3D прави и „варианти“ на един етаж, вероятно и при „вариант C“. Вносът трябва да **избира едно ниво** и да взима само неговите стени, врати и стаи. Иначе вратите от другите нива се закачат за грешни стени или изчезват.

### 2.5 Стаи `room` и височина на тавана

```
<!ELEMENT room (..., point+)>
<!ATTLIST room id level name areaVisible floorVisible ceilingVisible ceilingFlat ...>
<!ATTLIST point x y>
```
([HomeXMLHandler.java#l394](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/io/HomeXMLHandler.java#l394)–417)

- Стаята е многоъгълник от `point` в сантиметри. Площта не се пази във файла, изчислява се.
- Стаята **няма собствена височина на тавана**. Таванът е на `level.elevation + level.height`, а без нива на `home@wallHeight` ([S/j3d/Room3D.java#l698](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/j3d/Room3D.java#l698)–707). На последното ниво, ако `ceilingFlat` не е зададен, таванът следва височината на най-близките стени (същия файл, редове 709 и следващи). За нашето `S.H` най-добрият източник е `level.height`, после `home@wallHeight`, после най-честата `wall@height`.

### 2.6 Мебели `pieceOfFurniture`, `light`, `furnitureGroup`

- Общи атрибути: `x`, `y` (**център** на правоъгълника, [HomePieceOfFurniture.java#l1322](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/model/HomePieceOfFurniture.java#l1322)), `elevation`, `angle`, `width`, `depth`, `height`, `widthInPlan`/`depthInPlan` (различни от размерите при наклон pitch/roll), `visible`, `modelMirrored`, `name`, `catalogId`, `model` (име на запис в ZIP-а) ([HomeXMLHandler.java#l203](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/io/HomeXMLHandler.java#l200)–263; запис [HomeXMLExporter.java#l378](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/io/HomeXMLExporter.java#l381)–420).
- Контурът в плана е правоъгълник `widthInPlan × depthInPlan`, центриран в (x, y) и завъртян на `angle` ([HomePieceOfFurniture.java#l1664](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/model/HomePieceOfFurniture.java#l1664), [#l1807](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/model/HomePieceOfFurniture.java#l1807)). Това съвпада с нашите `furniture{x,y,w,d,h,a}`.
- **`furnitureGroup`** може да съдържа `pieceOfFurniture | doorOrWindow | furnitureGroup | light`, т.е. групите се влагат рекурсивно ([HomeXMLHandler.java#l217](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/io/HomeXMLHandler.java#l217)). Децата на групата се добавят в групата, не в дома ([#l649](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/io/HomeXMLHandler.java#l649)–666).
- Координатите на децата са **абсолютни** (в координатите на дома, не спрямо групата). При местене на групата всяко дете получава същото `dx` ([S/model/HomeFurnitureGroup.java#l946](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/model/HomeFurnitureGroup.java#l946)). При внос групата се разгръща и `x/y` на децата се ползват директно.
- 3D моделите (OBJ/DAE/3DS) не ни трябват. Достатъчни са размерите на правоъгълника.

## 3. Врати и прозорци `doorOrWindow`

```
<!ATTLIST doorOrWindow  (всички атрибути на мебел) +
  wallThickness "1"  wallDistance "0"  wallWidth "1"  wallLeft "0"
  wallHeight "1"  wallTop "0"  wallCutOutOnBothSides "false"
  widthDepthDeformable "true"  cutOutShape  boundToWall "true">
<!ELEMENT sash EMPTY> <!ATTLIST sash xAxis yAxis width startAngle endAngle>
```
([HomeXMLHandler.java#l271](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/io/HomeXMLHandler.java#l271)–291; запис [HomeXMLExporter.java#l453](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/io/HomeXMLExporter.java#l453)–465)

Най-важното: **в модела няма препратка от врата към стена.** Вратата е обикновена мебел със собствени x, y, angle и размери. Стената „знае“ за нея само геометрично:

- `Wall3D` взима всички видими врати и прозорци, **рекурсивно и в групите** (`getVisibleDoorsAndWindows`, [S/j3d/Wall3D.java#l650](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/j3d/Wall3D.java#l650)–663). Изрязва отвор там, където правоъгълникът на вратата **пресича многоъгълника на стената** и вертикалните интервали се застъпват ([#l311](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/j3d/Wall3D.java#l311)–353). Една врата може да пресича няколко стени, например в ъгъл или когато стената е разделена точно при вратата.
- „Успоредна на стената“ значи разлика в ъгъла ≤ **1°** за прави стени и ≤ 10° за извити (`STRAIGHT_WALL_ANGLE_MARGIN`, [HomePieceOfFurniture.java#l46](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/model/HomePieceOfFurniture.java#l46), `isParallelToWall` [#l1782](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/model/HomePieceOfFurniture.java#l1782)). Проверката е по модул π, затова врата, завъртяна на 180°, също е успоредна.
- `boundToWall` е само подсказка за UI: „true if the location and the size … were bound to a wall, last time they were updated“ ([S/model/HomeDoorOrWindow.java#l359](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/model/HomeDoorOrWindow.java#l359)). Флагът се нулира при всяка ръчна промяна на x, y, angle или depth ([#l379](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/model/HomeDoorOrWindow.java#l379)–420). Вдига се само ако вратата е изцяло в стени и магнитът е включен ([S/viewcontroller/PlanController.java#l6256](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/viewcontroller/PlanController.java#l6256)–6270). Затова `boundToWall="false"` **не значи**, че вратата не е в стена.
- `wallThickness` и `wallDistance` са **дроби от `depth`**, не сантиметри. `wallThickness` е дебелината на стената, за която е моделът. `wallDistance` е разстоянието от задната страна на вратата до стената ([HomeDoorOrWindow.java#l120](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/model/HomeDoorOrWindow.java#l120)–146). По същия начин `wallWidth`/`wallLeft` са дроби от `width`, а `wallHeight`/`wallTop` дроби от `height` ([#l164](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/model/HomeDoorOrWindow.java#l164); при изрязване [Wall3D.java#l1036](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/j3d/Wall3D.java#l1036)–1039).
- Когато магнитът поставя врата в права стена, `depth` става `wall.thickness / wallThickness`. Вратата се измества по нормалата така, че частта ѝ „в стената“ (от `wallDistance·depth` до `(wallDistance+wallThickness)·depth` от задната страна) да съвпадне с дебелината на стената ([PlanController.java#l2776](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/viewcontroller/PlanController.java#l2776)–2815). Следователно **центърът (x, y) на вратата обикновено не лежи на оста на стената.** Той е изместен с `(wallDistance + wallThickness/2 − 1/2)·depth` по оста на дълбочината. При рамка, по-дълбока от стената, центърът може да е **извън** дебелината на тънка преградна стена. Ако вратата не е разтеглима (`resizable="false"`, `widthDepthDeformable="false"`), `depth` изобщо не се променя.
- Старият формат пази врата като `<pieceOfFurniture doorOrWindow="true">`, а парсерът я превръща в `HomeDoorOrWindow` ([HomeXMLHandler.java#l1257](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/io/HomeXMLHandler.java#l1257)–1259; запис на атрибута за немодерни мебели [HomeXMLExporter.java#l425](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/io/HomeXMLExporter.java#l425)).
- **Врата или прозорец?** Във формата няма такъв атрибут, и двете са `doorOrWindow`. Различават се по `elevation` (вратите са на ~0), по `height`, по `catalogId` (напр. `eTeks#door…`) или по `name`. Името е преведено на езика на потребителя, затова търсене по „door“ е ненадеждно.
- `modelMirrored="true"` огледално обръща само 3D модела, т.е. страната на пантата ([Wall3D.java#l1107](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/j3d/Wall3D.java#l1107)). Правоъгълникът в плана не се променя. Посоката на отваряне се задава с `angle` (0 или π спрямо стената) и `modelMirrored`. Ако вносът сравнява ъгъла точно с ъгъла на стената, без модул π, губи всички врати, обърнати „навътре“.

## 4. Защо наивният внос губи врати

Конверторът, с който е получен `RILA_C`, не е в репото (комит `36dd686` добавя само готовия JSON). Схемата на вратите е `{id, wallId, t, w, h}`: позиция `t` по стената, без кота и без страна. Значи конверторът е трябвало сам да намери стена за всяка врата, а липсващите врати в спалнята и източната стая са тези, за които не е намерил. Възможни причини, подредени по вероятност според формата:

1. **Твърд толеранс по оста на стената.** Проверка от вида „разстояние от (x, y) до оста ≤ th/2“ пропуска врати, чийто център е изместен с `wallDistance`/`depth` (раздел 3). Най-силно засяга тънките вътрешни стени, а точно там са вратите на стаите.
2. **Врати в `furnitureGroup`.** Ако вносът обхожда само преките деца на `<home>`, вратите в групи не се виждат. Sweet Home 3D ги изрязва в стените, защото обхожда рекурсивно (раздел 3).
3. **Ъгъл без модул π или точно сравнение.** Врата на 180° спрямо стената, или с ъгъл, разминат с част от градуса, се отхвърля.
4. **Разделени стени.** Ако стената е разделена (Split wall) близо до вратата, центърът попада извън [0, 1] на двете отсечки, или вратата пресича и двете с по половината си ширина.
5. **Нива и варианти.** Ако файлът има няколко нива на една кота („варианти“), врата от ниво A може да се търси сред стените на ниво B, или да се изхвърли от филтър по ниво.
6. **Стар формат** `pieceOfFurniture doorOrWindow="true"`, когато се филтрира по име на елемент.
7. **`visible="false"`** или врата на скрито ниво.
8. **Няма елемент изобщо.** Отвор без врата често се чертае като празнина между две стени, а не като `doorOrWindow`. Тогава няма какво да се внесе и вратата трябва да се добави ръчно.

Кое от тези е реалната причина при `Rila.sh3d`, се разбира за секунди със скрипта в раздел 7.

## 5. Надеждно закачане на врата към стена

Ето алгоритъм, който повтаря логиката на Sweet Home 3D (пресичане на правоъгълници) и има резервен вариант с проекция:

1. **Събиране.** `doc.getElementsByTagName('doorOrWindow')`. Методът е рекурсивен и сам хваща вложените в `furnitureGroup`. Добавят се и `pieceOfFurniture[doorOrWindow="true"]`. Пропускат се тези с `visible="false"` и тези от други нива.
2. **Център на частта в стената.** С `c = (wallDistance + wallThickness/2 − 0.5) · depth` центърът е
   `px = x − sin(angle)·c`, `py = y + cos(angle)·c`.
   Посоката „назад“ е −y в локалните координати преди въртене. Знакът трябва да се провери върху един реален файл. Ако е грешен, отместването просто се удвоява, а стъпка 3 има толеранс, който го поема.
3. **Кандидати.** Всички прави стени на същото ниво, за които:
   - ъгълът е успореден по модул π с толеранс ~5° (по-щедро от 1° в Sweet Home 3D, защото вносът не бива да е по-строг от изрязването);
   - перпендикулярното разстояние `d` от (px, py) до оста е ≤ `th/2 + max(2 см, depth/2)`;
   - проекцията `t = ((p−a)·(b−a)) / L²` дава застъпване на отвора `[t·L − w/2, t·L + w/2]` с `[0, L]` поне 50 % от `w`.
4. **Избор.** Най-голямо застъпване по дължина, а при равенство най-малко `d`. Това е приближение на критерия на `Wall3D` за най-голямо сечение. По-точният вариант е сечение на правоъгълника на вратата с `Wall.getPoints()`, ако решим да изчисляваме многоъгълниците със съединенията.
5. **Запис в нашата схема.** `wallId`; `t = проекцията на центъра / L` (с `wallLeft`/`wallWidth`, ако отворът е по-тесен от модела: центърът на отвора е на `(wallLeft + wallWidth/2 − 0.5)·width` по ширината); `w = width·wallWidth/100` m; `h = height·wallHeight/100` m. За прозорци схемата трябва да се разшири с `z = (elevation + wallTop·height)/100`, а може и с `kind: 'door'|'window'`, `flip` (страна на отваряне по angle и `modelMirrored`).
6. **Нищо мълчаливо не се губи.** Врати без кандидат или с два равностойни кандидата се показват в доклад след вноса („2 врати не бяха закачени, ето къде са“), а не се изхвърлят.

Стените да се внасят с оригиналните `id`, а свързаността `wallAtStart`/`wallAtEnd` да се пази. Така после може да се слеят колинеарни отсечки, ако вратата е на шев.

## 6. Внос от браузъра: библиотеки, размер, лицензи

- **Самият Sweet Home 3D го прави в браузъра.** SweetHome3DJS носи `jszip.min.js` и `jsXmlSaxParser.min.js` ([trunk/SweetHome3DJS/lib](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3DJS/lib/)) и чете записа `Home.xml` от ZIP-а ([SweetHome3DJS/src/HomeRecorder.js#l57](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3DJS/src/HomeRecorder.js#l57), парсване [#l123](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3DJS/src/HomeRecorder.js#l123)).
- **Разархивиране.** Две възможности:
  - **fflate** (MIT). UMD сборката `fflate@0.8.2/umd/index.js` е ~33 kB, ~12 kB gzip. `unzipSync(bytes, {filter: f => f.name === 'Home.xml'})` разархивира само XML-а, без моделите и текстурите. Поддържа STORED и DEFLATE. Измерено от jsDelivr; лиценз по [npm](https://www.npmjs.com/package/fflate).
  - **JSZip** (MIT или GPLv3 по избор, [LICENSE](https://cdn.jsdelivr.net/npm/jszip@3.10.1/LICENSE.markdown)). `jszip@3.10.1/dist/jszip.min.js` е ~98 kB, ~28 kB gzip. API-то е асинхронно (`loadAsync`, после `file('Home.xml').async('string')`).
  Препоръка: **fflate**. По-малка е, MIT е, синхронна е и филтърът спестява работа при големи файлове. И двете се зареждат от CDN с фиксирана версия, като three.js.
- **XML.** Вграденият `DOMParser` (`parseFromString(text, 'application/xml')`) стига. Файлът е UTF-8 и няма външно DTD, което да се тегли. Грешка в XML се разпознава по елемент `<parsererror>`.
- **Размер.** `.sh3d` носи 3D моделите и текстурите си и често е десетки MB, но `Home.xml` обикновено е под 1 MB. `File.arrayBuffer()` зарежда целия файл в паметта, което е приемливо за браузър. С `filter` само XML-ът се разархивира. Записите са STORED при обикновен запис (раздел 1), така че „разархивирането“ често е само копиране.
- **Лицензи.** Sweet Home 3D е GPL v2 или по-нова ([заглавие на HomeXMLHandler.java](https://sourceforge.net/p/sweethome3d/code/9047/tree/trunk/SweetHome3D/src/com/eteks/sweethome3d/io/HomeXMLHandler.java#l1)). Да четем документирания формат със собствен код е безопасно. Да **не** копираме Java/JS код от него (напр. `HomeXMLHandler` или SweetHome3DJS) в нашето репо, ако не искаме GPL. Моделите във файла имат свои лицензи (атрибут `license`), но ние не ги внасяме, само размерите.
- **Поверителност.** Репото е публично. Внесеният план живее само в браузъра (localStorage, JSON експорт). `.sh3d` файлове и данни от тях не се комитват. Вграденият `RILA_C` също е данни от реален план и решението дали да остане е отделен въпрос.

## 7. Диагностика върху реален файл (само бройки)

Пуска се локално, без да се комитва нищо. Извежда само бройки:

```sh
python3 - Rila.sh3d <<'EOF'
import sys, zipfile, xml.etree.ElementTree as ET
z = zipfile.ZipFile(sys.argv[1]); print('entries:', [n for n in z.namelist() if not n[0].isdigit()])
root = ET.fromstring(z.read('Home.xml'))
top = [e for e in root if e.tag == 'doorOrWindow' or e.get('doorOrWindow') == 'true']
alld = [e for e in root.iter() if e.tag == 'doorOrWindow' or e.get('doorOrWindow') == 'true']
print('levels:', len(root.findall('level')), 'walls:', len(root.findall('wall')),
      'arc walls:', sum(1 for w in root.findall('wall') if float(w.get('arcExtent') or 0)))
print('doorOrWindow total:', len(alld), 'top-level:', len(top), 'inside groups:', len(alld) - len(top))
print('legacy pieceOfFurniture doorOrWindow=true:', sum(1 for e in alld if e.tag != 'doorOrWindow'))
print('hidden:', sum(1 for e in alld if e.get('visible') == 'false'),
      'boundToWall=false:', sum(1 for e in alld if e.get('boundToWall') == 'false'),
      'mirrored:', sum(1 for e in alld if e.get('modelMirrored') == 'true'))
print('elevation>50cm (likely windows):', sum(1 for e in alld if float(e.get('elevation') or 0) > 50))
print('by level:', {l: sum(1 for e in alld if e.get('level') == l) for l in {e.get('level') for e in alld}})
EOF
```

Ако `inside groups > 0` или `by level` показва повече от едно ниво, причината е в т. 2 или т. 5 от раздел 4. Ако бройката отговаря на очакваните врати, но след вноса те са 4, причината е в съпоставянето (т. 1, 3, 4) и се решава с алгоритъма от раздел 5.
