# Prosedürler: blok editörü

Prosedür, Java yazmak yerine birbirine geçirdiğiniz bloklardan oluşan bir programdır. Oyunda bir şey olunca (bir tetikleyici) ya da bir öğe veya başka bir prosedür onu çağırınca çalışır. MCEdge onu her motor için Java'ya çevirir.

## 1. Bir tane yapın

**Yeni öğe > Prosedür**. Sayfada ortada blok tuvali, solda araç kutusu, sağda yan panel vardır. Yeni bir prosedürde hazır bir **prosedür çalıştığında** bloğu bulunur: altına eklediğiniz bloklar programdır. Bununla başlamayan yığınlar saklanır ama çalışmaz.

Tuvalin üstündeki araç çubuğunda **Geri al**, **Yinele**, **Yakınlaş**, **Uzaklaş**, **Sığdır**, **Düzenle** ve **Blok ara** (**Ctrl+F**) vardır. Arama bloğu adıyla bulur; Enter en iyi eşleşmeyi seçili bloğun altına ekler. Bir bloğa sağ tıklayınca **Favorilere ekle**, **Prosedürü aç** (çağrı bloğunda), **Çoğalt** ve **Devre dışı bırak** çıkar. Araç kutusu **Favoriler**'inizi ve **Son kullanılanlar**'ı tutar. **?** editörün tüm klavye kısayollarını listeler; böylece tuval fare olmadan da kullanılır.

## 2. Bloklar ve taraflar

Araç kutusu kategorilere ayrılır: Akış, Mantık, Döngüler, Matematik, Metin, Listeler, Değişkenler, Dünya, Bloklar, Varlıklar, Oyuncular, Baloncuklar, Hologramlar, Bildirimler, Eşyalar, Efektler, Hasar, Mermiler, Parçacıklar, Sesler, Komutlar, Başarımlar, Skor tablosu, Arayüz ve istemci, Yönler ve Yapay zekâ hedefleri.

Her blok nerede çalıştığını gösterir: **S** sunucuda, **C** istemcide ya da iki tarafta. Karıştırabilirsiniz. Öbür tarafın bir bloğu geldiğinde MCEdge değerleri öbür tarafa taşıyan bir paket üretir; yan panel bu geçişleri sayar. Bir motorun üretemediği blok işaretlenir ve derleme onu üretilmeyenler arasında listeler.

## 3. Yan panel

| Sayfa | Ne gösterir |
| --- | --- |
| **Ayrıntılar > Ayarlar** | **Genel tetikleyici**, **Dönüş türü** ve **Bağımlılık denetimini atla**. |
| **Ayrıntılar > Yerel değişkenler** | Ad ve türle (sayı, mantık, metin, varlık, eşya yığını, blok durumu, yön, liste) değişken ekleyin. Yalnızca bu prosedürde yaşarlar. Genel ve oyuncu değişkenleri rayın **Değişkenler** bölümünde (Gelişmiş mod) yapılır. |
| **Ayrıntılar > Bağımlılıklar** | Blokların istediği değerler (`x`, `y`, `z`, `world`, `entity`...), tetikleyicinin sağladıkları ve bu prosedürü çalıştıran prosedür ya da alanlar. Tetikleyicinin sağlamadığı değer **sağlanmıyor** diye işaretlenir. |
| **Java** | Menü çubuğunda seçili motorun ürettiği Java, salt okunur. |

## 4. Tetikleyiciler

**Genel tetikleyici** prosedürü çalıştıran oyun olayını seçer: örneğin **Blok kırıldığında**, **Oyuncu her tikte**, **Oyuncu girdiğinde**, **Varlık öldüğünde** ya da **Mod istemcide yüklendiğinde**. Tetikleyici bloklarınızın kullandığı değerleri (oyuncu, konum, dünya) sağlar. **Yok** seçilirse prosedürü kendiliğinden hiçbir şey çalıştırmaz: öğeler ya da başka prosedürler çağırır.

Öğeler prosedürleri kendi alanlarıyla çağırır: bir eşyanın sağ tıkı, bir bloğun olayları, bir arayüzün **Açıldığında**'sı, bir düğmenin **Tıklanınca**'sı. Böyle bir alanın seçicisinde, o alan için yeni bir prosedür oluşturup açan **Yeni** düğmesi vardır. **Bağımlılıklar** sayfası alanın neler sağladığını listeler. **... prosedürünü çalıştır** blokları bir prosedürden başkasını çağırır; ona bir **Dönüş türü** verin, sonucunu da ilgili **... prosedürün verdiği ...** bloğu okur.

## 5. İstemci ve sunucu

Çoğu tetikleyici sunucuda çalışır. Birkaçı istemcide çalışır (**Mod istemcide yüklendiğinde**, istemcide dünyanın yüklenmesi ve kapanması, **Oyuncu havaya sol tıkladığında**, **Oyuncu boş elle sağ tıkladığında**) ve kod istemci için üretilir. Arayüz, baloncuk ya da hologram metni çoğunlukla istemcide çizilir; dünyayı değiştirmek ise sunucuda olmalıdır: **S** ve **C** işaretleri bunları ayırmanıza yardım eder.

## 6. Derleyin ve çalıştırın

Derleyip çalıştırın, sonra olayı gerçekleştirin. Bir prosedürde **Kullanımlar** onu çağıran her şeyi listeler; öğe listesi de hiçbir şeyin kullanmadığı prosedürleri gösterebilir.
