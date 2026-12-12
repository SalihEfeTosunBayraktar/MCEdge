# Yapay zekâ ajanı bağlama

MCEdge'in yerleşik bir MCP sunucusu vardır; böylece bir yapay zekâ ajanı (Claude Code, Codex, Gemini CLI, Cursor ve diğerleri) projenizde sizin gibi çalışabilir: uygulamayla aynı kod üzerinden aynı dosyaları okur ve yazar. Bir editörde yapabildiğiniz her şeyi ajan bir araçla yapabilir.

## 1. Bir ajan neler yapabilir

- **Öğeler:** öğeleri listeleme, okuma, oluşturma, güncelleme, yeniden adlandırma ve silme, denetleme (`list_elements`, `create_element`, `update_element`, `validate_project`) ve bir öğenin nerede kullanıldığını bulma.
- **Prosedürler:** blok kataloğunu ve tetikleyicileri okuma (`procedure_blocks`, `procedure_triggers`), sonra programları okuma ve yazma (`read_procedure`, `write_procedure`).
- **Arayüzler:** yerleşimleri okuma, yazma, denetleme ve önizleme (`read_gui_layout`, `write_gui_layout`, `check_gui_layout`, `preview_gui`).
- **Dokular:** doku oluşturma ve okuma; çizme, doldurma, yeniden boyutlandırma ve önizleme (`create_texture`, `read_texture`, `write_texture_pixels`, `edit_texture_region`, `preview_texture`); ayrıca piksel sanatı kılavuzları ve denetimleri.
- **Kaynaklar ve metin:** dokular, sesler, modeller, çeviriler ve etiketler.
- **Derleme, çalıştırma ve hata ayıklama:** derleme, jar dışa aktarma, istemci ya da sunucu başlatıp günlüklerini okuma, ekran görüntüsü alma, performans ölçme (bkz. hata ayıklama ve profil kılavuzu).
- **Git:** durum, fark, kayıt, dallar ve fazlası.

**Ajanlar** paneli (alt panel) bağlı bir ajanın yaptıklarını anında gösterir. Sizin değişiklikleriniz ve ajanınki aynı dosyalara gider; siz kaydedilmemiş çizim yaparken ajan bir dokuyu değiştirirse doku editörü hangi sürümün kalacağını sorar.

## 2. Bir tane bağlayın

1. Projenizi MCEdge'de açın.
2. **Yardım > Yapay zekâ ajanı bağla...** (Ajanlar panelinde de **Ajan bağla...** vardır; Basit mod menü öğesini gizler, bu yüzden Gelişmiş modu kullanın). Pencere bu kurulumun gerçek yollarıyla ve açık projenizle **Komut**'u gösterir; ayrıca **Claude Code** (bir terminalde çalıştırılacak komut), **OpenAI Codex** (`~/.codex/config.toml` için bir blok) ve **Gemini CLI, Cursor ve diğer istemciler** (bir `mcpServers` bloğu) için hazır kurulumu verir.
3. **... kurulumunu kopyala** düğmesini kullanın ve ajanınızın ayarlarını okuduğu yere yapıştırın. Bunu bir kez yaparsınız.

Sunucuyu ajan kendisi başlatır, stdio üzerinden. Sunucu için kurulu MCEdge gerekir: taşınabilir exe ajanlara hizmet veremez, pencere de bunu söyler.

## 3. Bir proje ya da birkaçı

Bir sunucu aynı anda bir proje klasörüyle çalışır. Ajanın projeler arasında geçebilmesi için komutta proje klasöründen sonra `--allow-projects <klasör>` ekleyin (daha fazla klasör için yineleyin; klasör bir proje ya da projeler içeren bir klasör olabilir). Ajan sonra istediği projenin mutlak klasörüyle `open_project` çağırır. Yalnız izin verilen klasörlerde çalışır, bundan sonra her araç yeni projeye ait olur ve açık projenin bir çağrısı, oyunu ya da Gradle görevi çalışırken reddedilir. `--allow-projects` yoksa sunucu kendi projesinde kalır.

## 4. Çalıştırmalar önce size sorar

Derleme, dışa aktarma, oyunu ya da sunucuyu başlatma ve bilgisayarınızda program çalıştıran diğer araçlar sizin onayınızı ister. **Pencere > Tercihler...** içinde **Ajan derleme ya da oyun başlattığında** ayarı vardır: **Her seferinde bana sor** (varsayılan) ya da **Sormadan izin ver**. Sor seçiliyken bir pencere ajanı ve aracı söyler, **Bir kez izin ver**, **Bu ajan oturumu için izin ver** ve **Reddet** seçeneklerini sunar; cevap vermezseniz hayır sayılır. Bu çalıştırmalar yalnız MCEdge projeyi açıkken de çalışır. Okuma, düzenleme ve git hiç sormaz.

## 5. İpuçları

Ajana projenin kendi sözcüklerini söyleyin (öğe kimlikleri, istediğiniz tetikleyici) ve ona `validate_project` çalıştırmasını, alabildiği önizlemelere bakmasını isteyin. Yaptığı her değişiklik sıradan bir dosya değişikliğidir: sürüm kontrolü onu gösterir.
