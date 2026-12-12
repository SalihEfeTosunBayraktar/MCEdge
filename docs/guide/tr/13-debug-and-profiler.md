# Hata ayıklama ve profil

MCEdge oyunu bir hata ayıklayıcı bağlanabilecek biçimde başlatabilir ve çalışan bir istemcinin ya da sunucunun zamanını nerede geçirdiğini ölçebilir. İkisi de **Derle ve çalıştır**'dan başlattığınız oyunla çalışır ve modunuza hiçbir şey eklemez.

## 1. İstemci ve sunucuda hata ayıklama

Basit mod bu menü öğelerini ve Profil panelini gizler; görmek için **Pencere > Tercihler...** (ya da **Pencere > Basit mod**) ile Gelişmiş'e geçin.

- **Derle ve çalıştır > İstemciyi hata ayıklamayla çalıştır** Minecraft'ı `127.0.0.1:5005` üzerinde açık bir Java hata ayıklayıcı portuyla başlatır.
- **Derle ve çalıştır > Sunucuyu hata ayıklamayla çalıştır** özel sunucuyu `127.0.0.1:5006` üzerindeki hata ayıklayıcı portuyla başlatır.

Üretilen koda ve modun Java'sına kesme noktası koymak için Java IDE'nizin hata ayıklayıcısını ("remote JVM debug" yapılandırması) o porta bağlayın. Portlar yalnız bu bilgisayarı dinler. İki port farklıdır; böylece istemci ve sunucuyu aynı anda hata ayıklayabilirsiniz. Günlükleri **Derleme çıktısı**'ndadır.

## 2. Profil paneli

Alttaki **Profil** panelini açın. Önce bir istemci ya da sunucu başlatın. Sonra:

1. **Ölçülecek oyun**'u seçin. Çalışan istemci ya da sunucuyu listeler; **Çalışan istemci ya da sunucu yok** hiçbir şeyin başlatılmadığı anlamına gelir.
2. **Ölçüm süresi**'ni (10, 30 ya da 60 sn) seçin ve **Ölç**'e tıklayın. Bu sırada normal oynayın; oyun çalışmaya devam eder. Sunucunun açılmayı bitirmiş olması gerekir (günlüğünde `Done (` görünür).
3. Raporu okuyun.

Kare sürelerini ölçmek için **Profil için istemci başlat (kare süreleri)**'ni kullanın: yalnız o çalıştırmada bulunan, dışa aktarılan jar'a hiç girmeyen küçük bir kare sayacıyla istemci başlatır.

### Rapor

Rapor ana iş parçacığının **Örnek** sayısını ve **Mod payı**'nı (modun kodunun bu sürenin ne kadarında yığında olduğu) gösterir; sunucuda **Tick** (tick başına milisaniye, TPS, en yavaş %1), istemcide **Kare** (FPS, **%1 düşük**, takılmalar); ayrıca **GC** duraklamaları, **GC sonrası bellek**, **Ayırma** ve **JVM CPU**. Bir tablo **Öğe**'leri **Pay** ve **Kendi kodu** ile ve en yoğun yöntemleri listeler; bir öğenin adına tıklayınca o öğe açılır. Prosedür blokları da adlandırılır; böylece hangi prosedürün hangi bloğunun yavaş olduğunu görürsünüz.

**İpuçları** bakmaya değer yerleri öğe ve blokla söyler: her tick varlık arayan ya da komut çalıştıran bir prosedür, çok büyük bir tick prosedürü, 50 ms'yi aşan tick'ler, takılan kareler, uzun çöp toplamalar, ağır bir öğe ve büyük dokular. **Proje dosyalarından** hiç ölçüm gerektirmeyen ipuçlarını gösterir.

Menüde istemci çoğunlukla bir sonraki kareyi bekler ve örneklenecek az şey olur: bir dünyada ölçün.

### Şu an ne yapıyor

**Şu an ne yapıyor** bir takılma ya da donma için çalışan oyunun iş parçacığı dökümünü alır: iş parçacıklarının birbirini bekleyip beklemediğini (**kilitlenme** adıyla söylenir), ana iş parçacığının ne yaptığını ve modun kodunun içindeki her iş parçacığını, her biri öğesi ve blokuyla gösterir.

### Karşılaştırma

Raporlar `out/profiles` içine kaydedilir ve **Kayıtlı raporlar** altında listelenir. İkisinde **Karşılaştırma için seç**'i işaretleyip **Seçilen ikisini karşılaştır**'ı kullanın; bir değişikliğin ne yaptığını **Önce** ve **Sonra** olarak görürsünüz: tick ve kare süreleri, mod payı, ayırma, GC ve her öğenin payı.

## 3. Sınırlar

Forge 1.16.5 Java 8'de çalışır ve diğer motorlardan çok daha az örnek verir. Fabric'te kare sayacı yalnız oyun içi arayüzü olan kareleri sayar (menülerde hiç). GPU süresi ölçülmez.

## 4. Ajanlar için

Aynı ölçümler MCP araçlarıdır: `profile_run`, `thread_dump`, `profile_reports`, `read_profile`, `compare_profiles` ve `optimization_hints`; `run_server`'ın `profile` ve `debug` seçenekleri vardır. Bir çalıştırma için uygulamanın açık olması ve varsayılan olarak sizin onayınız gerekir.
