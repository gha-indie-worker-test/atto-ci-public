// Standalone combinational unsigned counter reference, not Atto RTL lowering.
module request_counter_reference(input wire [63:0] x, cap,
 output wire issue_ok, release_ok, output wire [63:0] next_id, released, outstanding);
 assign issue_ok = x < cap;
 assign release_ok = x < cap;
 assign next_id = issue_ok ? x + 64'd1 : 64'd0;
 assign released = release_ok ? x + 64'd1 : 64'd0;
 assign outstanding = release_ok ? cap - x - 64'd1 : 64'd0;
endmodule
module request_counter_tb;
 reg [63:0] x,cap;
 wire issue_ok,release_ok;
 wire [63:0] next_id,released,outstanding;
 request_counter_reference dut(x,cap,issue_ok,release_ok,next_id,released,outstanding);
 reg [63:0] b[0:12];
 reg [64:0] widened;
 integer i,j,count;
 initial begin
 b[0]=0;b[1]=1;b[2]=2;b[3]=64'hffffffff;b[4]=64'h100000000;
 b[5]=64'h1fffffffffffff;b[6]=64'h20000000000000;b[7]=64'h20000000000001;
 b[8]=64'h7fffffffffffffff;b[9]=64'h8000000000000000;
 b[10]=64'hfffffffffffffffd;b[11]=64'hfffffffffffffffe;b[12]=64'hffffffffffffffff;
 count=0;
 for(i=0;i<13;i=i+1)for(j=0;j<13;j=j+1)begin
 x=b[i];cap=b[j];#1;widened={1'b0,x}+65'd1;
 if(x<cap)begin
 if(issue_ok!==1'b1||release_ok!==1'b1||widened[64]!==1'b0||next_id!==widened[63:0]||released!==widened[63:0]||outstanding!==cap-widened[63:0])$fatal(1,"admitted mismatch");
 end else if(issue_ok!==1'b0||release_ok!==1'b0||next_id!==64'd0||released!==64'd0||outstanding!==64'd0)$fatal(1,"denied mismatch");
 count=count+1;
 end
 $display("COUNTER_RTL_PASS issues=%0d releases=%0d RTL_REFERENCE_ONLY",count,count);
 $finish;
 end
endmodule
